require('dotenv').config();
const mongoose = require('mongoose');

let mongoServer = null;

async function connectTestDB() {
  if (process.env.MONGO_URI && !process.env.USE_MEMORY_DB) {
    await mongoose.connect(process.env.MONGO_URI, {
      dbName: `webconnect_test_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      serverSelectionTimeoutMS: 8000,
    });
    return;
  }

  const { MongoMemoryServer } = require('mongodb-memory-server');
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
}

async function disconnectTestDB() {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

module.exports = { connectTestDB, disconnectTestDB };
