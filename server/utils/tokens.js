/**
 * Session tokens.
 *
 *  - Access token: short-lived JWT (default 15 min) kept in memory by the client and
 *    sent as `Authorization: Bearer`. Carries the session id (`sid`) and the user's
 *    `tokenVersion` (`v`), so revoking either kills it immediately.
 *  - Refresh token: `<sessionId>.<random secret>` in an httpOnly cookie scoped to
 *    /api/auth. Only its SHA-256 is stored. It is rotated on every use; presenting an
 *    old one (after a short grace period) is treated as theft and revokes the session.
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Session = require('../models/Session');
const User = require('../models/User');
const { isId } = require('./validate');

const ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_TTL || '15m';
const REFRESH_TOKEN_DAYS = Math.max(1, Number(process.env.REFRESH_TOKEN_DAYS) || 30);
const REFRESH_TTL_MS = REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000;
const ROTATION_GRACE_MS = 30 * 1000;
const REFRESH_COOKIE = 'wc_rt';
const REFRESH_COOKIE_PATH = '/api/auth';
const MAX_SESSIONS_PER_USER = 20;
// How many retired secrets per session are remembered for theft detection.
const RETIRED_HASHES_KEPT = 10;

const JWT_OPTIONS = { algorithms: ['HS256'] };

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newSecret = () => crypto.randomBytes(32).toString('base64url');
const safeEqualHex = (a, b) =>
  typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
  crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

function signAccessToken(user, sessionId) {
  return jwt.sign(
    { id: String(user._id), sid: String(sessionId), v: user.tokenVersion || 0, typ: 'access' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_TTL }
  );
}

/** Throws on a bad/expired token; returns the decoded payload otherwise. */
function verifyAccessToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, JWT_OPTIONS);
  if (decoded.typ !== 'access' || !isId(decoded.id) || !isId(decoded.sid)) {
    throw new Error('Invalid token type');
  }
  return decoded;
}

const isSessionActive = (session) =>
  Boolean(session) && !session.revokedAt && session.expiresAt.getTime() > Date.now();

/**
 * Full check used by REST (`protect`) and the socket handshake: valid signature,
 * live session, current token version, existing user.
 * @returns {Promise<{ user, session, decoded } | null>}
 */
async function authenticateAccessToken(token) {
  if (typeof token !== 'string' || !token) return null;
  let decoded;
  try {
    decoded = verifyAccessToken(token);
  } catch {
    return null;
  }
  const [user, session] = await Promise.all([
    User.findById(decoded.id).select('-password'),
    Session.findById(decoded.sid).select('user revokedAt expiresAt'),
  ]);
  if (!user || !isSessionActive(session) || String(session.user) !== String(user._id)) return null;
  if ((user.tokenVersion || 0) !== decoded.v) return null;
  return { user, session, decoded };
}

const encodeRefresh = (sessionId, secret) => `${sessionId}.${secret}`;
const decodeRefresh = (raw) => {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  const [sessionId, secret, extra] = raw.split('.');
  if (extra !== undefined || !isId(sessionId) || !secret || !/^[A-Za-z0-9_-]{20,}$/.test(secret)) return null;
  return { sessionId, secret };
};

/** Creates a session for a fresh login. */
async function createSession(user, req) {
  const secret = newSecret();
  const session = await Session.create({
    user: user._id,
    tokenHash: sha256(secret),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    userAgent: String(req?.get?.('user-agent') || '').slice(0, 200),
  });

  // Bound stored sessions per user: drop the oldest beyond the cap.
  const extra = await Session.find({ user: user._id, revokedAt: null })
    .sort({ lastUsedAt: -1 })
    .skip(MAX_SESSIONS_PER_USER)
    .select('_id');
  if (extra.length) {
    await Session.updateMany(
      { _id: { $in: extra.map((s) => s._id) } },
      { $set: { revokedAt: new Date(), revokedReason: 'session_limit' } }
    );
  }

  return { session, refreshToken: encodeRefresh(session._id, secret), accessToken: signAccessToken(user, session._id) };
}

/**
 * Exchanges a refresh token for a new access token and a rotated refresh token.
 * @returns {Promise<{ ok: true, user, session, accessToken, refreshToken } | { ok: false, reason }>}
 */
async function rotateSession(rawRefresh) {
  const parsed = decodeRefresh(rawRefresh);
  if (!parsed) return { ok: false, reason: 'invalid' };

  const session = await Session.findById(parsed.sessionId);
  if (!isSessionActive(session)) return { ok: false, reason: 'expired' };

  const presented = sha256(parsed.secret);
  const isCurrent = safeEqualHex(presented, session.tokenHash);
  const isRecentPrevious =
    !isCurrent &&
    safeEqualHex(presented, session.prevTokenHash) &&
    session.rotatedAt &&
    Date.now() - session.rotatedAt.getTime() < ROTATION_GRACE_MS;

  if (!isCurrent && !isRecentPrevious) {
    const wasIssued = (session.retiredHashes || []).some((h) => safeEqualHex(presented, h));
    if (wasIssued) {
      // A secret we really issued, already rotated away, came back: someone else holds a
      // copy of this session. Kill it.
      await revokeSession(session._id, 'refresh_reuse');
      return { ok: false, reason: 'reuse', sessionId: String(session._id) };
    }
    // Never issued: a guess. Session ids are ObjectIds and partly predictable, so a guess
    // must NOT revoke the session, or anyone could log other users out.
    return { ok: false, reason: 'invalid' };
  }

  const user = await User.findById(session.user).select('-password');
  if (!user) return { ok: false, reason: 'invalid' };

  if (isRecentPrevious) {
    // A parallel request (another tab) already rotated this secret and the browser's
    // cookie jar is getting the new one from that response. Issue an access token only;
    // rotating again here would leave the jar holding a secret we no longer accept.
    return { ok: true, user, session, accessToken: signAccessToken(user, session._id), refreshToken: null };
  }

  const secret = newSecret();
  const updated = await Session.findOneAndUpdate(
    { _id: session._id, tokenHash: session.tokenHash, revokedAt: null },
    {
      $set: {
        tokenHash: sha256(secret),
        prevTokenHash: session.tokenHash,
        rotatedAt: new Date(),
        lastUsedAt: new Date(),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
      $push: { retiredHashes: { $each: [session.tokenHash], $slice: -RETIRED_HASHES_KEPT } },
    },
    { returnDocument: 'after' }
  );
  if (!updated) {
    // Lost a race with a concurrent rotation of the same secret: it is now the
    // "previous" one and inside the grace window, so this resolves on the retry.
    return rotateSession(rawRefresh);
  }

  return {
    ok: true,
    user,
    session: updated,
    accessToken: signAccessToken(user, updated._id),
    refreshToken: encodeRefresh(updated._id, secret),
  };
}

async function revokeSession(sessionId, reason = 'logout') {
  if (!isId(sessionId)) return;
  await Session.updateOne({ _id: sessionId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } });
}

/** Logs a user out everywhere: every session and every outstanding access token. */
async function revokeAllSessions(userId, reason = 'logout_all') {
  await Promise.all([
    Session.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } }),
    User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } }),
  ]);
}

/** Session id from a raw refresh cookie, without validating its secret. */
const sessionIdFromRefresh = (raw) => decodeRefresh(raw)?.sessionId || null;

module.exports = {
  ACCESS_TOKEN_TTL,
  REFRESH_COOKIE,
  REFRESH_COOKIE_PATH,
  REFRESH_TTL_MS,
  signAccessToken,
  verifyAccessToken,
  authenticateAccessToken,
  createSession,
  rotateSession,
  revokeSession,
  revokeAllSessions,
  sessionIdFromRefresh,
};
