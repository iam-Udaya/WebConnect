/**
 * Environment Variable Validation Script
 * Verifies required variables before deployment
 */
require('dotenv').config();

const requiredEnv = ['MONGO_URI', 'JWT_SECRET'];
const optionalEnv = ['PORT', 'CLIENT_URL', 'NODE_ENV', 'JWT_EXPIRES_IN'];

console.log('🔍 Checking environment configuration...\n');
let hasErrors = false;

requiredEnv.forEach((key) => {
  if (!process.env[key] || process.env[key].includes('CHANGE_ME')) {
    console.error(`❌ Missing or placeholder required variable: ${key}`);
    hasErrors = true;
  } else {
    console.log(`✅ ${key} is configured`);
  }
});

optionalEnv.forEach((key) => {
  console.log(`ℹ️  ${key}: ${process.env[key] || '(default)'}`);
});

if (hasErrors) {
  console.error('\n🚨 Environment validation failed. Please update your .env file before deploying.');
  process.exit(1);
} else {
  console.log('\n✨ Environment configuration valid!');
  process.exit(0);
}
