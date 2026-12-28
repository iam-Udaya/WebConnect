/**
 * Startup migration and periodic cleanup for uploaded files.
 */
const fs = require('fs');
const path = require('path');
const Upload = require('../models/Upload');
const Message = require('../models/Message');
const User = require('../models/User');
const { UPLOAD_DIR, TYPES, detectFileType } = require('./files');
const { getStorage, STAGING_DIR } = require('./storage');
const { escapeRegex } = require('./validate');

const DAY_MS = 24 * 60 * 60 * 1000;
const LEGACY_FILE_RE = /\/uploads\/(file-[A-Za-z0-9-]+\.[a-z0-9]{2,5})(?:[?#].*)?$/;

/**
 * Before Phase 2, messages stored a public /uploads URL. Give each one an Upload
 * record so it is served through signed URLs like new attachments. These old files
 * are on local disk; with another storage driver they are copied into it.
 */
async function migrateLegacyAttachments() {
  const legacy = await Message.find({ upload: null, fileUrl: { $regex: '/uploads/file-' } }).select('fileUrl fileName sender isDeleted');
  let migrated = 0;
  for (const msg of legacy) {
    const match = LEGACY_FILE_RE.exec(msg.fileUrl);
    const storedName = match?.[1];
    if (!storedName || msg.isDeleted) continue;
    const filePath = path.join(UPLOAD_DIR, storedName);
    let stat;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      continue; // file is gone; nothing to serve
    }
    const ext = path.extname(storedName).toLowerCase();
    const detected = TYPES[ext] ? await detectFileType(filePath, ext) : null;
    if (!detected) continue; // legacy file that fails today's checks is never served
    await getStorage().copyIn(storedName, filePath, detected.mime);
    const existing = await Upload.findOne({ storedName });
    const upload =
      existing ||
      (await Upload.create({
        owner: msg.sender,
        kind: 'attachment',
        storedName,
        originalName: msg.fileName || storedName,
        mimeType: detected.mime,
        size: stat.size,
        message: msg._id,
      }));
    await Message.updateOne({ _id: msg._id }, { $set: { upload: upload._id, fileType: detected.mime } });
    migrated += 1;
  }
  if (migrated) console.log(`🔧 Migrated ${migrated} legacy attachment(s) to signed URLs`);
}

/**
 * - Attachments uploaded but never sent within 24h: deleted.
 * - Avatars uploaded but not in use after 24h: deleted.
 * - Deleted-upload records older than 24h (kept for quota accounting): purged.
 * - Staged files left behind by an interrupted upload (older than 1h): deleted.
 */
async function cleanupUploads() {
  const cutoff = new Date(Date.now() - DAY_MS);

  const orphans = await Upload.find({ kind: 'attachment', message: null, deletedAt: null, createdAt: { $lt: cutoff } }).select('storedName');
  for (const u of orphans) {
    await Upload.updateOne({ _id: u._id }, { $set: { deletedAt: new Date() } });
    await getStorage().remove(u.storedName);
  }

  const avatars = await Upload.find({ kind: 'avatar', deletedAt: null, createdAt: { $lt: cutoff } }).select('storedName');
  for (const u of avatars) {
    const inUse = await User.exists({ avatar: { $regex: `/${escapeRegex(u.storedName)}$` } });
    if (inUse) continue;
    await Upload.updateOne({ _id: u._id }, { $set: { deletedAt: new Date() } });
    await getStorage().remove(u.storedName);
  }

  await Upload.deleteMany({ deletedAt: { $ne: null, $lt: cutoff } });

  const stagedCutoff = Date.now() - 60 * 60 * 1000;
  for (const name of await fs.promises.readdir(STAGING_DIR).catch(() => [])) {
    const filePath = path.join(STAGING_DIR, name);
    const stat = await fs.promises.stat(filePath).catch(() => null);
    if (stat?.isFile() && stat.mtimeMs < stagedCutoff) await fs.promises.unlink(filePath).catch(() => {});
  }
}

let timer = null;
function startUploadCleanup(intervalMs = 60 * 60 * 1000) {
  if (timer) return;
  const run = () => cleanupUploads().catch((err) => console.error('⚠️ Upload cleanup failed:', err.message));
  timer = setInterval(run, intervalMs);
  timer.unref();
}

module.exports = { migrateLegacyAttachments, cleanupUploads, startUploadCleanup };
