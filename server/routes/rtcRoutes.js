const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { getIceServers } = require('../controllers/rtcController');

router.get('/ice-servers', protect, getIceServers);

module.exports = router;
