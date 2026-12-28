/**
 * File storage helpers: public base URL, signed attachment URLs, content sniffing.
 *
 * Attachments are never served statically. Clients only ever receive
 * short-lived HMAC-signed URLs, and only through responses that already
 * passed an authorization check (room/DM access). Fresh URLs are issued by
 * the authenticated GET /api/files/:id/url endpoint, which re-checks access.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Overridable so tests (and deployments with a mounted volume) can choose the location.
const UPLOAD_DIR = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(__dirname, '../uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const SIGNED_URL_TTL_SEC = 6 * 60 * 60; // 6h
const SIGN_BUCKET_SEC = 15 * 60; // round expiry so repeated signing yields a cacheable URL

function publicBaseUrl() {
  const configured = process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL;
  const base = configured || `http://localhost:${process.env.PORT || 5000}`;
  return base.replace(/\/+$/, '');
}

let cachedKey = null;
let cachedFrom = null;
function signingKey() {
  const source = process.env.FILE_URL_SECRET || process.env.JWT_SECRET || '';
  if (!source) throw new Error('No secret available to sign file URLs');
  if (cachedFrom !== source) {
    // Derived, purpose-bound key: a leaked file signature never helps forge a JWT.
    cachedKey = crypto.createHmac('sha256', source).update('webconnect:file-url:v1').digest();
    cachedFrom = source;
  }
  return cachedKey;
}

const signatureFor = (uploadId, exp) =>
  crypto.createHmac('sha256', signingKey()).update(`${uploadId}.${exp}`).digest('base64url');

function signFileUrl(uploadId, ttlSec = SIGNED_URL_TTL_SEC) {
  const id = String(uploadId);
  const now = Math.floor(Date.now() / 1000);
  const exp = Math.ceil((now + ttlSec) / SIGN_BUCKET_SEC) * SIGN_BUCKET_SEC;
  return `${publicBaseUrl()}/files/${id}?exp=${exp}&sig=${signatureFor(id, exp)}`;
}

function verifyFileSignature(uploadId, exp, sig) {
  if (typeof exp !== 'string' || typeof sig !== 'string' || !/^\d{1,12}$/.test(exp)) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(signatureFor(String(uploadId), exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/** Public avatar URL for a stored avatar file. */
const avatarUrlFor = (storedName) => `${publicBaseUrl()}/uploads/${storedName}`;

const AVATAR_NAME_RE = /^avatar-[A-Za-z0-9-]+\.(png|jpe?g|gif|webp)$/;
const STORED_NAME_RE = /^(file|avatar)-[A-Za-z0-9-]+\.[a-z0-9]{2,5}$/;

/** Random, unguessable stored filename. The extension comes from the verified type, never the user. */
const randomStoredName = (prefix, ext) => `${prefix}-${crypto.randomBytes(16).toString('hex')}${ext}`;

const storedPath = (storedName) => {
  if (!STORED_NAME_RE.test(storedName)) throw new Error('Invalid stored file name');
  return path.join(UPLOAD_DIR, storedName);
};

async function unlinkQuietly(storedName) {
  try {
    await fs.promises.unlink(storedPath(storedName));
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`⚠️ Could not delete upload ${storedName}: ${err.message}`);
  }
}

/* ---------------------------- content sniffing ---------------------------- */

/** Canonical type for each allowed extension. */
const TYPES = {
  '.jpg': { mime: 'image/jpeg', kind: 'image' },
  '.jpeg': { mime: 'image/jpeg', kind: 'image' },
  '.png': { mime: 'image/png', kind: 'image' },
  '.gif': { mime: 'image/gif', kind: 'image' },
  '.webp': { mime: 'image/webp', kind: 'image' },
  '.pdf': { mime: 'application/pdf', kind: 'document' },
  '.txt': { mime: 'text/plain', kind: 'document' },
  '.docx': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'document' },
  '.xlsx': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'document' },
  '.zip': { mime: 'application/zip', kind: 'document' },
  '.webm': { mime: 'audio/webm', kind: 'audio' },
  '.ogg': { mime: 'audio/ogg', kind: 'audio' },
  '.wav': { mime: 'audio/wav', kind: 'audio' },
  '.mp3': { mime: 'audio/mpeg', kind: 'audio' },
  '.m4a': { mime: 'audio/mp4', kind: 'audio' },
  '.aac': { mime: 'audio/aac', kind: 'audio' },
};

const startsWith = (buf, bytes, offset = 0) => bytes.every((b, i) => buf[offset + i] === b);
const ascii = (buf, str, offset = 0) => buf.toString('latin1', offset, offset + str.length) === str;

/** Each extension's magic-byte check. */
const MAGIC = {
  '.jpg': (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  '.jpeg': (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  '.png': (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  '.gif': (b) => ascii(b, 'GIF87a') || ascii(b, 'GIF89a'),
  '.webp': (b) => ascii(b, 'RIFF') && ascii(b, 'WEBP', 8),
  '.pdf': (b) => ascii(b, '%PDF-'),
  '.docx': (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]),
  '.xlsx': (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]),
  '.zip': (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]),
  '.webm': (b) => startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]),
  '.ogg': (b) => ascii(b, 'OggS'),
  '.wav': (b) => ascii(b, 'RIFF') && ascii(b, 'WAVE', 8),
  '.mp3': (b) => ascii(b, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  '.m4a': (b) => ascii(b, 'ftyp', 4),
  '.aac': (b) => b[0] === 0xff && (b[1] & 0xf6) === 0xf0,
  // Plain text: valid UTF-8 and no NUL bytes. (Always served as a download with nosniff,
  // so HTML-looking text can never render as a page.)
  '.txt': (b) => {
    if (b.includes(0x00)) return false;
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, Math.max(0, b.length - 4)));
    } catch {
      return false;
    }
    return true;
  },
};

const SNIFF_BYTES = 4100;

async function readHead(filePath) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(SNIFF_BYTES);
    const { bytesRead } = await handle.read(buf, 0, SNIFF_BYTES, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Verifies that a file's bytes match its extension.
 * @returns {Promise<{mime:string, kind:string}|null>}
 */
async function detectFileType(filePath, ext) {
  const type = TYPES[ext];
  const check = MAGIC[ext];
  if (!type || !check) return null;
  const head = await readHead(filePath);
  if (head.length === 0) return null;
  return check(head) ? type : null;
}

module.exports = {
  UPLOAD_DIR,
  TYPES,
  AVATAR_NAME_RE,
  publicBaseUrl,
  signFileUrl,
  verifyFileSignature,
  avatarUrlFor,
  randomStoredName,
  storedPath,
  unlinkQuietly,
  detectFileType,
};
