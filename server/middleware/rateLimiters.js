const rateLimit = require('express-rate-limit');

/** Per-user (not per-IP) upload rate: 30 uploads per 15 minutes. */
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `upload:${req.user._id}`,
  message: { message: 'Too many uploads. Please wait a few minutes.' },
});

module.exports = { uploadLimiter };
