const express = require('express');
const http = require('http');
const path = require('path');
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
const socketHandler = require('./socket/socketHandler');

const app = express();
const server = http.createServer(app);

const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

// Socket.io setup
const io = new Server(server, {
  cors: {
    origin: CLIENT_URL,
    methods: ['GET', 'POST'],
  },
});

// Database Status Tracking & Connection Management
let dbStatus = {
  connected: false,
  retrying: false,
  error: null,
  lastAttempt: null,
};

async function connectDB() {
  const primaryUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/webconnect';
  dbStatus.lastAttempt = new Date();

  try {
    await mongoose.connect(primaryUri, {
      serverSelectionTimeoutMS: 5000,
    });
    dbStatus.connected = true;
    dbStatus.error = null;
    console.log('✅ MongoDB connected');
  } catch (primaryErr) {
    dbStatus.connected = false;
    dbStatus.error = primaryErr.message;
    console.warn(`⚠️ Primary MongoDB connection failed: ${primaryErr.message}`);

    // If primary was a remote URI, attempt local fallback
    if (primaryUri.includes('mongodb+srv://') || primaryUri.includes('@')) {
      const localUri = 'mongodb://127.0.0.1:27017/webconnect';
      console.log(`🔄 Attempting fallback to local MongoDB (${localUri})...`);
      try {
        await mongoose.connect(localUri, { serverSelectionTimeoutMS: 3000 });
        dbStatus.connected = true;
        dbStatus.error = null;
        console.log('✅ Connected to local MongoDB fallback');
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
const allowedOrigins = process.env.CLIENT_URL
  ? process.env.CLIENT_URL.split(',').map((u) => u.trim())
  : ['http://localhost:5173'];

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

// Body Parsers with payload size limits
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// NoSQL Query Injection Protection
app.use(mongoSanitize());

// HTTP Request Logger
app.use(morgan('dev'));

// Static files directory for uploads
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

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
      error: dbStatus.error,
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
      error: dbStatus.error,
    });
  }
  next();
});

// REST Routes
app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/conversations', conversationRoutes);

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
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    message: err.message || 'Internal Server Error',
  });
});

// Socket.io events
socketHandler(io);

// Start server and begin database connection when run directly
const PORT = process.env.PORT || 5000;
if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    connectDB();
  });
}

module.exports = { app, server, io, connectDB, dbStatus };
