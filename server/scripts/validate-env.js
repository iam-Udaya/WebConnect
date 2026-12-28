/**
 * Environment Variable Validation Script
 * Verifies required variables before deployment: `npm run check-env`
 */
require('dotenv').config();
const { checkSecurityConfig } = require('../config/security');

console.log('🔍 Checking environment configuration...\n');

// This script exists to gate deployments, so always apply the production rules.
const { errors, warnings } = checkSecurityConfig({ ...process.env, NODE_ENV: 'production' });

['MONGO_URI', 'JWT_SECRET'].forEach((key) => {
  if (process.env[key]) console.log(`✅ ${key} is set`);
});
['PORT', 'CLIENT_URL', 'NODE_ENV', 'JWT_EXPIRES_IN'].forEach((key) => {
  console.log(`ℹ️  ${key}: ${process.env[key] || '(default)'}`);
});

warnings.forEach((w) => console.warn(`⚠️  ${w}`));
errors.forEach((e) => console.error(`❌ ${e}`));

if (errors.length) {
  console.error('\n🚨 Environment validation failed. Fix the errors above before deploying.');
  process.exit(1);
}
console.log('\n✨ Environment configuration valid!');
process.exit(0);
