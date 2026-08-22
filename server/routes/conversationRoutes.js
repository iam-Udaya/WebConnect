const express = require('express');
const router = express.Router();
const { getDMMessages } = require('../controllers/conversationController');
const { protect } = require('../middleware/authMiddleware');

router.get('/:recipientId/messages', protect, getDMMessages);

module.exports = router;
