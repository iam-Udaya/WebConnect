/**
 * One-off: copy uploads that are still on this server's disk into the configured
 * storage (Supabase). Safe to run more than once: objects already there are skipped.
 *
 *   STORAGE_DRIVER=supabase (plus SUPABASE_* in .env), then:  npm run migrate-uploads
 *
 * Only files with a live (not deleted) Upload record are copied. Local files are
 * left in place; delete server/uploads/* yourself once you have checked the app.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Upload = require('../models/Upload');
const { UPLOAD_DIR, STORED_NAME_RE } = require('../utils/files');
const { getStorage } = require('../utils/storage');

async function main() {
  const storage = getStorage();
  if (storage.name === 'local') {
    console.error('❌ STORAGE_DRIVER is "local": there is nowhere to migrate to. Set STORAGE_DRIVER=supabase first.');
    process.exit(1);
  }
  await storage.init();
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/webconnect', { serverSelectionTimeoutMS: 5000 });

  const uploads = await Upload.find({ deletedAt: null }).select('storedName mimeType').lean();
  let copied = 0;
  let missing = 0;
  let failed = 0;
  for (const u of uploads) {
    if (!STORED_NAME_RE.test(u.storedName)) continue;
    const filePath = path.join(UPLOAD_DIR, u.storedName);
    if (!fs.existsSync(filePath)) {
      missing += 1;
      continue;
    }
    try {
      await storage.copyIn(u.storedName, filePath, u.mimeType);
      copied += 1;
    } catch (err) {
      failed += 1;
      console.warn(`⚠️ ${u.storedName}: ${err.message}`);
    }
  }

  console.log(`✅ Copied ${copied} file(s) to ${storage.name}. Not on this disk: ${missing}. Failed: ${failed}.`);
  await mongoose.disconnect();
  process.exit(failed ? 1 : 0);
}

main().catch(async (err) => {
  console.error(`❌ Migration failed: ${err.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
