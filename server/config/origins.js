/**
 * Browser origins allowed to call the API (CORS, Socket.io and the cookie-based
 * auth endpoints). CLIENT_URL may be a comma-separated list.
 */
const parseOrigins = (value) =>
  value
    ? value
        .split(',')
        .map((u) => u.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    : ['http://localhost:5173'];

const allowedOrigins = parseOrigins(process.env.CLIENT_URL);

const isAllowedOrigin = (origin) => typeof origin === 'string' && allowedOrigins.includes(origin);

module.exports = { allowedOrigins, isAllowedOrigin, parseOrigins };
