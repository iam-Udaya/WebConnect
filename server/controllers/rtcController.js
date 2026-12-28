const crypto = require('crypto');

const DEFAULT_STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];
const TURN_CREDENTIAL_TTL_S = 60 * 60;

const list = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

// @desc  ICE servers for WebRTC calls. TURN credentials are minted per user and expire,
//        so they never sit in the public frontend bundle.
// @route GET /api/rtc/ice-servers
const getIceServers = (req, res) => {
  const stun = process.env.STUN_URLS !== undefined ? list(process.env.STUN_URLS) : DEFAULT_STUN;
  const iceServers = stun.length ? [{ urls: stun }] : [];

  const turnUrls = list(process.env.TURN_URLS);
  if (turnUrls.length) {
    if (process.env.TURN_SECRET) {
      // coturn "use-auth-secret" / TURN REST API: username = expiry:userId,
      // credential = base64(HMAC-SHA1(secret, username)).
      const username = `${Math.floor(Date.now() / 1000) + TURN_CREDENTIAL_TTL_S}:${req.user._id}`;
      const credential = crypto.createHmac('sha1', process.env.TURN_SECRET).update(username).digest('base64');
      iceServers.push({ urls: turnUrls, username, credential });
    } else if (process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
      iceServers.push({ urls: turnUrls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
    }
  }

  // RTC_RELAY_ONLY hides each user's public IP from the other side (needs TURN).
  const relayOnly = process.env.RTC_RELAY_ONLY === 'true' && iceServers.some((s) => s.credential);
  res.set('Cache-Control', 'no-store');
  res.json({ iceServers, iceTransportPolicy: relayOnly ? 'relay' : 'all', ttlSeconds: TURN_CREDENTIAL_TTL_S });
};

module.exports = { getIceServers };
