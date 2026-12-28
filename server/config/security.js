/**
 * Secret / configuration checks shared by server startup and `npm run check-env`.
 */
const PLACEHOLDER_RE = /change[_-]?me|your[_-]?super[_-]?secret|secret[_-]?key|^secret$|^password$|example/i;
const MIN_SECRET_LENGTH = 32;

function checkSecurityConfig(env = process.env) {
  const errors = [];
  const warnings = [];
  const isProd = env.NODE_ENV === 'production';

  const secret = env.JWT_SECRET || '';
  if (!secret) {
    errors.push('JWT_SECRET is not set.');
  } else if (secret.length < MIN_SECRET_LENGTH || PLACEHOLDER_RE.test(secret)) {
    (isProd ? errors : warnings).push(
      `JWT_SECRET is weak or a placeholder (need >= ${MIN_SECRET_LENGTH} random chars). ` +
        "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
    );
  }

  if (isProd) {
    if (!env.MONGO_URI) errors.push('MONGO_URI is not set.');
    if (!env.CLIENT_URL) errors.push('CLIENT_URL is not set (CORS would fall back to localhost).');
    const publicUrl = env.PUBLIC_API_URL || env.RENDER_EXTERNAL_URL;
    if (!publicUrl) {
      errors.push('PUBLIC_API_URL is not set (needed to build attachment and avatar URLs, e.g. https://api.example.com).');
    } else if (!/^https:\/\//.test(publicUrl)) {
      errors.push('PUBLIC_API_URL must use https:// in production.');
    }
    if (env.TRUST_PROXY !== undefined && !/^\d+$/.test(env.TRUST_PROXY)) {
      errors.push('TRUST_PROXY must be a whole number of proxy hops (e.g. 1).');
    }
    if (env.CLIENT_URL && /localhost|127\.0\.0\.1/.test(env.CLIENT_URL)) {
      warnings.push('CLIENT_URL points at localhost in production.');
    }
  }

  return { errors, warnings };
}

/** Exits the process when the configuration is unsafe to run. */
function assertSecureConfig(env = process.env) {
  const { errors, warnings } = checkSecurityConfig(env);
  warnings.forEach((w) => console.warn(`⚠️  ${w}`));
  if (errors.length) {
    errors.forEach((e) => console.error(`❌ ${e}`));
    console.error('🚨 Refusing to start with an insecure configuration.');
    process.exit(1);
  }
}

module.exports = { checkSecurityConfig, assertSecureConfig, MIN_SECRET_LENGTH };
