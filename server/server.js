const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const morgan = require('morgan');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const roomRoutes = require('./routes/roomRoutes');
const conversationRoutes = require('./routes/conversationRoutes');
const fileRoutes = require('./routes/fileRoutes');
const rtcRoutes = require('./routes/rtcRoutes');
const { serveSignedFile, serveAvatar } = require('./controllers/fileController');
const { migrateLegacyAttachments, startUploadCleanup } = require('./utils/maintenance');
const { getStorage } = require('./utils/storage');
const socketHandler = require('./socket/socketHandler');
const User = require('./models/User');
const Room = require('./models/Room');
const { migrateConversationKeys } = require('./utils/conversations');
const { assertSecureConfig } = require('./config/security');
const { allowedOrigins } = require('./config/origins');

const app = express();
const server = http.createServer(app);

const isProduction = process.env.NODE_ENV === 'production';

// Socket.io setup
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
  },
  // Largest legitimate event is a 5000-point whiteboard stroke (~150 KB).
  maxHttpBufferSize: 256 * 1024,
});

// Behind Render/Vercel/Nginx the client IP arrives in X-Forwarded-For. Trust exactly
// the configured number of proxy hops so rate limits see real client IPs (never `true`,
// which would let clients spoof their IP).
const trustProxyHops = Number(process.env.TRUST_PROXY ?? (process.env.NODE_ENV === 'production' ? 1 : 0));
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) app.set('trust proxy', trustProxyHops);
// Lets controllers update live sockets when room access changes.
app.set('io', io);

// Database Status Tracking & Connection Management
let dbStatus = {
  connected: false,
  retrying: false,
  error: null,
  lastAttempt: null,
  // True only once this process owns the connection (connectDB was called). Tests
  // import the app and manage their own throwaway DB; they must never trigger a
  // reconnect to the real MONGO_URI.
  managed: false,
};

async function runStartupMigrations() {
  try {
    await User.backfillUsernameLower();
    await Room.backfillNameLower();
    await migrateConversationKeys();
    await migrateLegacyAttachments();
  } catch (err) {
    console.error('⚠️ Startup migration failed:', err.message);
  }
}

async function connectDB() {
  const primaryUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/webconnect';
  dbStatus.managed = true;
  dbStatus.lastAttempt = new Date();

  try {
    await mongoose.connect(primaryUri, {
      serverSelectionTimeoutMS: 5000,
    });
    dbStatus.connected = true;
    dbStatus.error = null;
    console.log('✅ MongoDB connected');
    await runStartupMigrations();
  } catch (primaryErr) {
    dbStatus.connected = false;
    dbStatus.error = primaryErr.message;
    console.warn(`⚠️ Primary MongoDB connection failed: ${primaryErr.message}`);

    // Development convenience only: in production, silently writing to a different
    // (local, empty) database would split data and hide the outage.
    if (!isProduction && (primaryUri.includes('mongodb+srv://') || primaryUri.includes('@'))) {
      const localUri = 'mongodb://127.0.0.1:27017/webconnect';
      console.log(`🔄 Attempting fallback to local MongoDB (${localUri})...`);
      try {
        await mongoose.connect(localUri, { serverSelectionTimeoutMS: 3000 });
        dbStatus.connected = true;
        dbStatus.error = null;
        console.log('✅ Connected to local MongoDB fallback');
        await runStartupMigrations();
        return;
      } catch (localErr) {
        console.warn(`⚠️ Local MongoDB fallback failed: ${localErr.message}`);
      }
    }

    // Schedule retry without crashing the server process
    if (!dbStatus.retrying) {
      dbStatus.retrying = true;
      console.log('⏳ Will retry MongoDB connection in 10s...');
      setTimeout(() => {
        dbStatus.retrying = false;
        connectDB();
      }, 10000);
    }
  }
}

mongoose.connection.on('disconnected', () => {
  dbStatus.connected = false;
  if (!dbStatus.managed) return;
  console.warn('⚠️ MongoDB connection lost. Scheduling reconnect...');
  if (!dbStatus.retrying) {
    dbStatus.retrying = true;
    setTimeout(() => {
      dbStatus.retrying = false;
      connectDB();
    }, 5000);
  }
});

mongoose.connection.on('connected', () => {
  dbStatus.connected = true;
  dbStatus.error = null;
});

mongoose.connection.on('reconnected', () => {
  dbStatus.connected = true;
  dbStatus.error = null;
  console.log('✅ MongoDB reconnected');
});

// Security Headers (Helmet)
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// CORS configuration with production support
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Blocked by CORS policy'));
      }
    },
    credentials: true,
  })
);

// Body parsers. No JSON endpoint needs more than a few KB; files go through multer.
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

// NoSQL Query Injection Protection
app.use(mongoSanitize());

// HTTP request log: Apache "combined" format in production, compact in development, off in tests.
if (process.env.NODE_ENV !== 'test') app.use(morgan(isProduction ? 'combined' : 'dev'));

// Files. Attachments are NEVER served statically: only via signed, expiring URLs.
// /uploads serves avatar images only (they are public by design).
const fileLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many file requests' },
});
app.get('/files/:id', fileLimiter, (req, res, next) => {
  if (!dbStatus.connected) return res.status(503).json({ message: 'Temporarily unavailable' });
  return serveSignedFile(req, res, next);
});
app.get('/uploads/:name', fileLimiter, serveAvatar);

// Rate Limiting
const generalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests from this IP, please try again later.' },
});

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // 30 attempts per 15 min
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Please try again after 15 minutes.' },
});

// Apply rate limiting
app.use('/api', generalApiLimiter);
app.use('/api/auth/login', authRateLimiter);
app.use('/api/auth/register', authRateLimiter);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: dbStatus.connected ? 'OK' : 'DEGRADED',
    uptime: Math.round(process.uptime()),
    database: {
      connected: dbStatus.connected,
      error: isProduction ? undefined : dbStatus.error,
      lastAttempt: dbStatus.lastAttempt,
    },
  });
});

// Database availability check for API endpoints (except health)
app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  if (!dbStatus.connected) {
    return res.status(503).json({
      message: 'Database temporarily unavailable. The server is attempting to reconnect.',
      error: isProduction ? undefined : dbStatus.error,
    });
  }
  next();
});

// REST Routes
app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/rtc', rtcRoutes);

// Root health check
app.get('/', (req, res) => {
  res.json({
    message: '🚀 WebConnect API is running!',
    status: dbStatus.connected ? 'OK' : 'DEGRADED',
    database: dbStatus.connected ? 'connected' : 'reconnecting',
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// Error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
  if (err.name === 'MulterError') status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  if (err.message === 'Blocked by CORS policy') status = 403;
  if (err.type === 'entity.parse.failed') status = 400;
  if (err.type === 'entity.too.large') status = 413;

  if (status >= 500) console.error(err.stack);
  res.status(status).json({
    // Client errors explain themselves; server errors never expose internals.
    message: status < 500 ? err.message : 'Internal Server Error',
  });
});

// Socket.io events
socketHandler(io);

// Start server and begin database connection when run directly
const PORT = process.env.PORT || 5000;
if (require.main === module) {
  assertSecureConfig();
  const storage = getStorage();
  storage
    .init()
    .then(() => {
      console.log(`🗄️  File storage: ${storage.name}${storage.bucket ? ` (bucket "${storage.bucket}")` : ''}`);
      server.listen(PORT, () => {
        console.log(`🚀 Server running on http://localhost:${PORT}`);
        connectDB();
        startUploadCleanup();
      });
    })
    .catch((err) => {
      console.error(`❌ File storage is not ready: ${err.message}`);
      process.exit(1);
    });
}

module.exports = { app, server, io, connectDB, dbStatus };
