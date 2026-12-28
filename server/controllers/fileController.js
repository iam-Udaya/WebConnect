const Upload = require('../models/Upload');
const Message = require('../models/Message');
const { canAccessMessage } = require('../utils/access');
const { isId } = require('../utils/validate');
const { serverError } = require('../utils/http');
const { AVATAR_NAME_RE, signFileUrl, verifyFileSignature } = require('../utils/files');
const { getStorage } = require('../utils/storage');
const path = require('path');

// Only these render inline; everything else is forced to download.
const INLINE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

/** Headers that stop any served file from executing as a page on the API origin. */
function setSafeFileHeaders(res, mimeType, downloadName) {
  res.setHeader('Content-Type', mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; sandbox");
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  const inline = INLINE_TYPES.has(mimeType) || mimeType.startsWith('audio/');
  const safeName = (downloadName || 'file').replace(/["\\\r\n]/g, '_');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${safeName.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
  );
}

const notFound = (res) => res.status(404).json({ message: 'File not found' });

/** Streams a stored file (local disk or Supabase) after the caller set the headers. */
async function sendStored(res, storedName) {
  const file = await getStorage().open(storedName);
  if (!file) {
    res.removeHeader('Content-Disposition');
    res.removeHeader('Cache-Control');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return notFound(res);
  }
  res.setHeader('Content-Length', String(file.size));
  file.stream.on('error', (err) => {
    console.warn(`⚠️ Could not read ${storedName}: ${err.message}`);
    res.destroy(err);
  });
  return file.stream.pipe(res);
}

// @desc  Serve an attachment through a signed, expiring URL
// @route GET /files/:id?exp=&sig=
const serveSignedFile = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id) || !verifyFileSignature(id, req.query.exp, req.query.sig)) {
      return res.status(403).json({ message: 'This link is invalid or has expired' });
    }

    const upload = await Upload.findById(id).select('storedName mimeType originalName kind deletedAt message');
    if (!upload || upload.deletedAt || upload.kind !== 'attachment' || !upload.message) return notFound(res);

    const expiresIn = Math.max(0, Number(req.query.exp) - Math.floor(Date.now() / 1000));
    setSafeFileHeaders(res, upload.mimeType, upload.originalName);
    res.setHeader('Cache-Control', `private, max-age=${Math.min(expiresIn, 3600)}`);
    return await sendStored(res, upload.storedName);
  } catch (error) {
    if (res.headersSent) return res.destroy(error);
    return serverError(res, error);
  }
};

// @desc  Issue a fresh signed URL (re-checks the caller's access to the message)
// @route GET /api/files/:id/url
const getFreshFileUrl = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) return notFound(res);
    const upload = await Upload.findById(id).select('message deletedAt kind');
    if (!upload || upload.deletedAt || upload.kind !== 'attachment' || !upload.message) return notFound(res);

    const message = await Message.findById(upload.message).select('room sender recipient isDeleted upload');
    if (!message || message.isDeleted || String(message.upload) !== String(upload._id)) return notFound(res);
    if (!(await canAccessMessage(message, req.user._id))) return notFound(res);

    return res.json({ fileUrl: signFileUrl(upload._id) });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Public avatar images (and nothing else) from the uploads directory
// @route GET /uploads/:name
const serveAvatar = async (req, res) => {
  const { name } = req.params;
  if (!AVATAR_NAME_RE.test(name)) return notFound(res);
  const ext = path.extname(name).toLowerCase();
  const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }[ext];
  setSafeFileHeaders(res, mime, name);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  try {
    return await sendStored(res, name);
  } catch (error) {
    if (res.headersSent) return res.destroy(error);
    return serverError(res, error);
  }
};

module.exports = { serveSignedFile, getFreshFileUrl, serveAvatar };
