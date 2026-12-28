const { authenticateAccessToken, verifyAccessToken } = require('../utils/tokens');

/** Kept for callers that only need the signature check. */
const verifyToken = (token) => verifyAccessToken(token);

/**
 * Requires a valid access token for a live session. Sets req.user and req.session
 * (the login session, not express-session).
 */
const protect = async (req, res, next) => {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }

  try {
    const auth = await authenticateAccessToken(header.slice(7));
    if (!auth) {
      return res.status(401).json({ message: 'Not authorized, token failed' });
    }
    req.user = auth.user;
    req.authSession = auth.session;
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = { protect, verifyToken };
