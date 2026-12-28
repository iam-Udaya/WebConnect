require('dotenv').config();
const mongoose = require('mongoose');

let mongoServer = null;

/**
 * Tests never use MONGO_URI (that is the app's real database). They run against an
 * in-memory MongoDB by default. To use a real server instead (e.g. a local mongod),
 * set TEST_MONGO_URI explicitly; each run gets its own throwaway database that is
 * dropped afterwards. Remote/production-looking URIs are refused.
 */
function resolveTestUri() {
  const uri = process.env.TEST_MONGO_URI;
  if (!uri) return null;
  const problems = [];
  if (process.env.MONGO_URI && uri.trim() === process.env.MONGO_URI.trim()) {
    problems.push('TEST_MONGO_URI is the same as MONGO_URI');
  }
  if (/prod/i.test(uri)) problems.push('TEST_MONGO_URI looks like a production database');
  if (/^mongodb\+srv:/i.test(uri) && process.env.TEST_ALLOW_REMOTE_DB !== '1') {
    problems.push('TEST_MONGO_URI is a remote (mongodb+srv) cluster; set TEST_ALLOW_REMOTE_DB=1 if that is really intended');
  }
  if (problems.length) {
    throw new Error(`Refusing to run tests: ${problems.join('; ')}.`);
  }
  return uri;
}

async function connectTestDB() {
  const uri = resolveTestUri();
  if (uri) {
    await mongoose.connect(uri, {
      dbName: `webconnect_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
      serverSelectionTimeoutMS: 8000,
    });
    return;
  }

  const { MongoMemoryServer } = require('mongodb-memory-server');
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
}

async function disconnectTestDB() {
  if (process.env.UPLOAD_DIR && process.env.UPLOAD_DIR.includes('webconnect-test-uploads-')) {
    require('fs').rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true });
  }
  if (mongoose.connection.readyState === 1) {
    // Only ever drops the per-run database created above.
    if (mongoServer || mongoose.connection.name.startsWith('webconnect_test_')) {
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect();
  }
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

module.exports = { connectTestDB, disconnectTestDB, resolveTestUri };
