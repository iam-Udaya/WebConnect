/**
 * Secret / configuration checks shared by server startup and `npm run check-env`.
 */
const PLACEHOLDER_RE = /change[_-]?me|your[_-]?super[_-]?secret|secret[_-]?key|^secret$|^password$|example/i;
const MIN_SECRET_LENGTH = 32;

/** The role claim of a legacy Supabase JWT key ('anon' / 'service_role'), or ''. */
function jwtRole(key) {
  try {
    return JSON.parse(Buffer.from(String(key).split('.')[1] || '', 'base64url').toString()).role || '';
  } catch {
    return '';
  }
}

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

  const driver = String(env.STORAGE_DRIVER || 'local').toLowerCase();
  if (driver === 'supabase') {
    const url = env.SUPABASE_URL || '';
    let parsedOk = false;
    try {
      parsedOk = Boolean(new URL(url).hostname);
    } catch {
      parsedOk = false;
    }
    if (!url) errors.push('STORAGE_DRIVER=supabase but SUPABASE_URL is not set.');
    else if (!parsedOk || /[<>]/.test(url)) {
      errors.push('SUPABASE_URL is not a valid URL; use your project URL, e.g. https://abcdefghijklmnopqrst.supabase.co (Project Settings -> API).');
    } else if (!/^https:\/\//.test(url) && !(!isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(url))) {
      errors.push('SUPABASE_URL must use https:// (e.g. https://<project>.supabase.co).');
    }
    const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
    if (!key) {
      errors.push('STORAGE_DRIVER=supabase but SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is not set.');
    } else if (key.startsWith('sb_publishable_') || jwtRole(key) === 'anon') {
      errors.push('SUPABASE_SECRET_KEY is the public (publishable/anon) key. Use the secret key (sb_secret_...) or the service_role key.');
    } else if (key.length < 32 || /[<>]/.test(key) || PLACEHOLDER_RE.test(key)) {
      errors.push('SUPABASE_SECRET_KEY looks like a placeholder. Copy the secret key from Project Settings -> API Keys.');
    }
    if (env.SUPABASE_BUCKET && !/^[a-z0-9][a-z0-9._-]{2,62}$/.test(env.SUPABASE_BUCKET)) {
      errors.push('SUPABASE_BUCKET must be 3-63 lowercase letters, digits, dots, dashes or underscores.');
    }
  } else if (driver !== 'local') {
    errors.push(`STORAGE_DRIVER must be "local" or "supabase" (got "${driver}").`);
  } else if (isProd) {
    warnings.push(
      'Uploads are stored on this server\'s disk (STORAGE_DRIVER=local). On hosts with ephemeral disks ' +
        '(Render, Railway, most containers) they are lost on every restart; use STORAGE_DRIVER=supabase.'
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
