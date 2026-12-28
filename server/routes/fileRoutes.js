const express = require('express');
const router = express.Router();
const { getFreshFileUrl } = require('../controllers/fileController');
const { protect } = require('../middleware/authMiddleware');

// Authenticated: re-checks access to the message, then issues a new signed URL.
router.get('/:id/url', protect, getFreshFileUrl);

module.exports = router;
