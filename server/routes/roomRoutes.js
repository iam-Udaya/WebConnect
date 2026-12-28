const express = require('express');
const router = express.Router();
const {
  getRooms,
  createRoom,
  verifyRoomPassword,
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
const upload = require('../middleware/uploadMiddleware');

router.get('/', protect, getRooms);
router.post('/', protect, createRoom);
router.put('/:id', protect, updateRoom);
router.delete('/:id', protect, deleteRoom);
router.get('/:id/members', protect, getRoomMembers);
router.post('/:id/verify', protect, verifyRoomPassword);
router.get('/:id/pinned', protect, getPinnedMessages);
router.get('/:id/messages/search', protect, searchMessages);
router.get('/:id/messages', protect, getRoomMessages);
router.get('/messages/starred', protect, getStarredMessages);
router.get('/messages/:messageId/replies', protect, getMessageReplies);
router.put('/messages/:messageId', protect, updateMessage);
router.delete('/messages/:messageId', protect, deleteMessage);
router.post('/messages/:messageId/react', protect, reactToMessage);
router.post('/messages/:messageId/star', protect, toggleStarMessage);
router.post('/upload', protect, upload.single('file'), uploadFile);

module.exports = router;
