/**
 * Upload pipeline:  enforceQuota -> multer (whitelisted extension, size cap,
 * random stored name, written to a staging folder) -> verifyUpload (magic bytes,
 * post-quota, then saved to storage: local disk or Supabase) -> controller.
 */
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const Upload = require('../models/Upload');
const { TYPES, randomStoredName, detectFileType } = require('../utils/files');
const { getStorage, STAGING_DIR } = require('../utils/storage');

const MB = 1024 * 1024;
const ATTACHMENT_MAX_BYTES = 10 * MB;
const AVATAR_MAX_BYTES = 2 * MB;
const DAILY_QUOTA_BYTES = 200 * MB;
const DAILY_QUOTA_FILES = 100;

const AVATAR_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

const clientError = (message, status = 400) => {
  const err = new Error(message);
  err.status = status;
  return err;
};

const extOf = (name) => path.extname(String(name || '')).toLowerCase();

async function usageLast24h(userId) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [row] = await Upload.aggregate([
    { $match: { owner: userId, createdAt: { $gte: since } } },
    { $group: { _id: null, bytes: { $sum: '$size' }, files: { $sum: 1 } } },
  ]);
  return { bytes: row?.bytes || 0, files: row?.files || 0 };
}

/** Rejects before any bytes hit the disk when the user is already over quota. */
const enforceQuota = async (req, res, next) => {
  try {
    const usage = await usageLast24h(req.user._id);
    const incoming = Number(req.headers['content-length']) || 0;
    if (usage.files >= DAILY_QUOTA_FILES || usage.bytes + incoming > DAILY_QUOTA_BYTES + MB) {
      return next(clientError('Daily upload limit reached. Try again tomorrow.', 429));
    }
    req.uploadUsage = usage;
    return next();
  } catch (err) {
    return next(err);
  }
};

function makeMulter({ prefix, allowedExtensions, maxBytes }) {
  return multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, STAGING_DIR),
      // Never use the client's filename on disk.
      filename: (req, file, cb) => cb(null, randomStoredName(prefix, extOf(file.originalname))),
    }),
    limits: { fileSize: maxBytes, files: 1, fields: 5, parts: 6 },
    fileFilter: (req, file, cb) => {
      const ext = extOf(file.originalname);
      if (!allowedExtensions.has(ext)) {
        return cb(
          clientError(
            prefix === 'avatar'
              ? 'Avatar must be a JPEG, PNG, GIF or WebP image.'
              : 'Unsupported file format. Only images, audio files, PDFs, text documents, and archives are allowed.'
          ),
          false
        );
      }
      return cb(null, true);
    },
  });
}

const attachmentMulter = makeMulter({
  prefix: 'file',
  allowedExtensions: new Set(Object.keys(TYPES)),
  maxBytes: ATTACHMENT_MAX_BYTES,
});
const avatarMulter = makeMulter({ prefix: 'avatar', allowedExtensions: AVATAR_EXTENSIONS, maxBytes: AVATAR_MAX_BYTES });

/**
 * After multer: the bytes must match the extension (the client's Content-Type is ignored),
 * and the file must fit the remaining quota. Records the Upload and sets req.upload.
 */
const discardStaged = async (file) => {
  try {
    await fs.promises.unlink(file.path);
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`⚠️ Could not delete staged upload: ${err.message}`);
  }
};

const verifyUpload = (kind) => async (req, res, next) => {
  const file = req.file;
  if (!file) return next(clientError('No file uploaded'));
  let saved = false;
  try {
    const ext = extOf(file.originalname);
    const detected = await detectFileType(file.path, ext);
    if (!detected || (kind === 'avatar' && detected.kind !== 'image')) {
      await discardStaged(file);
      return next(clientError("The file's contents do not match its type."));
    }

    const usage = req.uploadUsage || { bytes: 0, files: 0 };
    if (usage.bytes + file.size > DAILY_QUOTA_BYTES) {
      await discardStaged(file);
      return next(clientError('Daily upload limit reached. Try again tomorrow.', 429));
    }

    await getStorage().save(file.filename, file.path, detected.mime);
    saved = true;

    req.upload = await Upload.create({
      owner: req.user._id,
      kind,
      storedName: file.filename,
      originalName: path.basename(String(file.originalname)).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 255),
      mimeType: detected.mime,
      size: file.size,
    });
    return next();
  } catch (err) {
    if (saved) await getStorage().remove(file.filename);
    else await discardStaged(file);
    return next(err);
  }
};

const attachmentUpload = [enforceQuota, attachmentMulter.single('file'), verifyUpload('attachment')];
const avatarUpload = [enforceQuota, avatarMulter.single('avatar'), verifyUpload('avatar')];

module.exports = {
  attachmentUpload,
  avatarUpload,
  ATTACHMENT_MAX_BYTES,
  AVATAR_MAX_BYTES,
  DAILY_QUOTA_BYTES,
  DAILY_QUOTA_FILES,
};
