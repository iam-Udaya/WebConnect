// Runs before each test file: keep test uploads out of the real uploads directory.
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'webconnect-test-uploads-'));

// Never let tests reach the real file storage configured in .env (dotenv does not
// override variables that are already set). storage-supabase.test.js uses a mock.
process.env.STORAGE_DRIVER = 'local';
for (const key of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_BUCKET']) {
  process.env[key] = '';
}
