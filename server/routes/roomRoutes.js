const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const {
  getRooms,
  createRoom,
  verifyRoomPassword,
  leaveRoom,
  getRoomMessages,
  updateMessage,
  deleteMessage,
  reactToMessage,
  uploadFile,
  searchMessages,
  getMessageReplies,
  getPinnedMessages,
  toggleStarMessage,
  getStarredMessages,
  updateRoom,
  deleteRoom,
  getRoomMembers,
} = require('../controllers/roomController');
const { protect } = require('../middleware/authMiddleware');
const { requireRoomAccess } = require('../utils/access');
const { attachmentUpload } = require('../middleware/uploadMiddleware');
const { uploadLimiter } = require('../middleware/rateLimiters');

// Room-password brute force protection: 5 wrong guesses per user per room per 15 min.
// Keyed by user (not IP) so it holds behind proxies and across IP rotation.
const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${req.user._id}:${req.params.id}`,
  message: { message: 'Too many wrong room passwords. Try again in 15 minutes.' },
});

router.get('/', protect, getRooms);
router.post('/', protect, createRoom);
router.put('/:id', protect, updateRoom);
router.delete('/:id', protect, deleteRoom);
router.post('/:id/verify', protect, verifyLimiter, verifyRoomPassword);
router.post('/:id/leave', protect, requireRoomAccess, leaveRoom);
router.get('/:id/members', protect, requireRoomAccess, getRoomMembers);
router.get('/:id/pinned', protect, requireRoomAccess, getPinnedMessages);
router.get('/:id/messages/search', protect, requireRoomAccess, searchMessages);
router.get('/:id/messages', protect, requireRoomAccess, getRoomMessages);
router.get('/messages/starred', protect, getStarredMessages);
router.get('/messages/:messageId/replies', protect, getMessageReplies);
router.put('/messages/:messageId', protect, updateMessage);
router.delete('/messages/:messageId', protect, deleteMessage);
router.post('/messages/:messageId/react', protect, reactToMessage);
router.post('/messages/:messageId/star', protect, toggleStarMessage);
router.post('/upload', protect, uploadLimiter, ...attachmentUpload, uploadFile);

module.exports = router;
