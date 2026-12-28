const express = require('express');
const router = express.Router();
const {
  registerUser,
  loginUser,
  refreshSession,
  logoutUser,
  logoutAllDevices,
  getMe,
  getUsers,
  updateProfile,
  uploadAvatar,
} = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');
const { avatarUpload } = require('../middleware/uploadMiddleware');
const { uploadLimiter } = require('../middleware/rateLimiters');
const { requireTrustedOrigin } = require('../utils/cookies');

// Endpoints that set or read the refresh cookie only accept our own frontend origins (CSRF).
router.post('/register', requireTrustedOrigin, registerUser);
router.post('/login', requireTrustedOrigin, loginUser);
router.post('/refresh', requireTrustedOrigin, refreshSession);
router.post('/logout', requireTrustedOrigin, logoutUser);
router.post('/logout-all', requireTrustedOrigin, protect, logoutAllDevices);
router.get('/me', protect, getMe);
router.get('/users', protect, getUsers);
router.put('/profile', protect, updateProfile);
router.post('/avatar', protect, uploadLimiter, ...avatarUpload, uploadAvatar);

module.exports = router;
