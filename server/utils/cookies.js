/**
 * Refresh-cookie settings and a CSRF guard for the endpoints that read it.
 */
const { allowedOrigins, isAllowedOrigin } = require('../config/origins');
const { publicBaseUrl } = require('./files');
const { REFRESH_COOKIE, REFRESH_COOKIE_PATH, REFRESH_TTL_MS } = require('./tokens');

function parseCookies(header) {
  const out = {};
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim();
    const raw = part.slice(eq + 1).trim();
    try {
      out[name] = decodeURIComponent(raw);
    } catch {
      out[name] = raw;
    }
  }
  return out;
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

const isSecureDeployment = () =>
  process.env.NODE_ENV === 'production' || publicBaseUrl().startsWith('https://');

/**
 * strict  when the frontend and API share a hostname (or it is configured),
 * none    when they live on different sites (e.g. *.vercel.app + *.onrender.com),
 *         which browsers only allow with Secure; the Origin check below then
 *         provides the CSRF protection that SameSite would have.
 */
function refreshCookieSameSite() {
  const configured = String(process.env.COOKIE_SAMESITE || '').toLowerCase();
  if (['strict', 'lax', 'none'].includes(configured)) return configured;
  const apiHost = hostOf(publicBaseUrl());
  const sameHost = allowedOrigins.every((o) => hostOf(o) === apiHost);
  if (sameHost) return 'strict';
  return isSecureDeployment() ? 'none' : 'lax';
}

function refreshCookieOptions() {
  const sameSite = refreshCookieSameSite();
  const secure = sameSite === 'none' || isSecureDeployment();
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: REFRESH_COOKIE_PATH,
    maxAge: REFRESH_TTL_MS,
    // CHIPS: lets the cross-site cookie keep working where third-party cookies are blocked.
    ...(sameSite === 'none' ? { partitioned: true } : {}),
  };
}

function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE, token, refreshCookieOptions());
}

function clearRefreshCookie(res) {
  const { maxAge, ...opts } = refreshCookieOptions(); // eslint-disable-line no-unused-vars
  res.clearCookie(REFRESH_COOKIE, opts);
}

const readRefreshCookie = (req) => parseCookies(req.headers.cookie)[REFRESH_COOKIE] || null;

/**
 * CSRF guard for cookie-authenticated endpoints. Browsers always attach Origin to
 * cross-site POSTs (forms and fetch alike), so a forged request always carries a
 * foreign Origin and is refused here. A request with neither Origin nor Referer
 * did not come from a web page (curl, native apps, server-to-server) and cannot
 * ride on a victim's browser cookies, so it is allowed.
 */
function requireTrustedOrigin(req, res, next) {
  let origin = req.get('origin');
  if (origin === undefined) {
    const referer = req.get('referer');
    if (referer === undefined) return next();
    try {
      origin = new URL(referer).origin;
    } catch {
      origin = '';
    }
  }
  if (!isAllowedOrigin(origin)) {
    return res.status(403).json({ message: 'Request origin not allowed' });
  }
  return next();
}

module.exports = {
  parseCookies,
  refreshCookieOptions,
  setRefreshCookie,
  clearRefreshCookie,
  readRefreshCookie,
  requireTrustedOrigin,
};
