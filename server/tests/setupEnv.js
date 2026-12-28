// Runs before each test file: keep test uploads out of the real uploads directory.
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'webconnect-test-uploads-'));
