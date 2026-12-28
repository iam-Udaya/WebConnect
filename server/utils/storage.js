/**
 * Where uploaded bytes live. The rest of the app never touches files directly.
 *
 *   STORAGE_DRIVER=local     (default) files in UPLOAD_DIR on this server's disk
 *   STORAGE_DRIVER=supabase  files in a PRIVATE Supabase Storage bucket
 *
 * Either way the API stays the gatekeeper: browsers never get a storage URL, only
 * this server's signed, expiring /files/:id links (attachments) or /uploads/:name
 * (avatars), so every access check and safety header still applies.
 *
 * Uploads are first written by multer to a staging folder, sniffed, and only then
 * saved into storage under their random stored name.
 */
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { UPLOAD_DIR, TYPES, STORED_NAME_RE } = require('./files');

const STAGING_DIR = path.join(UPLOAD_DIR, '.incoming');
if (!fs.existsSync(STAGING_DIR)) fs.mkdirSync(STAGING_DIR, { recursive: true });

const assertName = (storedName) => {
  if (typeof storedName !== 'string' || !STORED_NAME_RE.test(storedName)) {
    throw new Error('Invalid stored file name');
  }
};

const removeQuietly = async (filePath) => {
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`⚠️ Could not delete ${path.basename(filePath)}: ${err.message}`);
  }
};

/* --------------------------------- local --------------------------------- */

function createLocalStorage() {
  const fileFor = (storedName) => {
    assertName(storedName);
    return path.join(UPLOAD_DIR, storedName);
  };

  return {
    name: 'local',
    async init() {},
    async save(storedName, stagedPath) {
      await fs.promises.rename(stagedPath, fileFor(storedName));
    },
    async copyIn(storedName, sourcePath) {
      const target = fileFor(storedName);
      if (path.resolve(sourcePath) !== path.resolve(target)) await fs.promises.copyFile(sourcePath, target);
    },
    async open(storedName) {
      const filePath = fileFor(storedName);
      try {
        const stat = await fs.promises.stat(filePath);
        if (!stat.isFile()) return null;
        return { stream: fs.createReadStream(filePath), size: stat.size };
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },
    async remove(storedName) {
      await removeQuietly(fileFor(storedName));
    },
  };
}

/* -------------------------------- supabase -------------------------------- */

const ALLOWED_MIME_TYPES = [...new Set(Object.values(TYPES).map((t) => t.mime))];
const BUCKET_FILE_LIMIT = 10 * 1024 * 1024;

const supabaseKey = (env = process.env) => env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';

const isNotFound = (error) =>
  Boolean(error) &&
  (Number(error.status) === 404 ||
    Number(error.statusCode) === 404 ||
    String(error.statusCode) === '404' ||
    /not.?found/i.test(error.message || ''));

const isDuplicate = (error) =>
  Boolean(error) &&
  (Number(error.status) === 409 || String(error.statusCode) === '409' || /already exists|duplicate/i.test(error.message || ''));

function createSupabaseStorage(env = process.env) {
  const { StorageClient } = require('@supabase/storage-js');
  const baseUrl = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = supabaseKey(env);
  const bucket = env.SUPABASE_BUCKET || 'webconnect-uploads';
  if (!baseUrl || !key) throw new Error('STORAGE_DRIVER=supabase needs SUPABASE_URL and SUPABASE_SECRET_KEY');
  try {
    new URL(baseUrl);
  } catch {
    throw new Error('SUPABASE_URL is not a valid URL (expected https://<project-id>.supabase.co)');
  }

  const client = new StorageClient(`${baseUrl}/storage/v1`, { apikey: key, Authorization: `Bearer ${key}` });
  const files = () => client.from(bucket);
  // Avatars and attachments in separate folders, under their random stored names.
  const objectKey = (storedName) => {
    assertName(storedName);
    return `${storedName.startsWith('avatar-') ? 'avatars' : 'attachments'}/${storedName}`;
  };

  const upload = async (storedName, sourcePath, mimeType) => {
    const body = await fs.promises.readFile(sourcePath);
    const { error } = await files().upload(objectKey(storedName), body, {
      contentType: mimeType || 'application/octet-stream',
      upsert: false, // stored names are random; never overwrite
      cacheControl: '3600',
    });
    if (error) throw new Error(`Supabase upload failed: ${error.message}`);
  };

  return {
    name: 'supabase',
    bucket,

    /** Ensures the bucket exists and is PRIVATE; refuses to run against a public one. */
    async init() {
      const { data, error } = await client.getBucket(bucket);
      if (error && !isNotFound(error)) throw new Error(`Cannot reach Supabase Storage: ${error.message}`);
      if (data) {
        if (data.public) {
          throw new Error(
            `Supabase bucket "${bucket}" is PUBLIC. Anyone with a file's path could download it without ` +
              'permission. Make it private in the Supabase dashboard (Storage -> bucket -> Edit).'
          );
        }
        return;
      }
      const created = await client.createBucket(bucket, {
        public: false,
        fileSizeLimit: BUCKET_FILE_LIMIT,
        allowedMimeTypes: ALLOWED_MIME_TYPES,
      });
      if (created.error && !isDuplicate(created.error)) {
        throw new Error(`Could not create Supabase bucket "${bucket}": ${created.error.message}`);
      }
      console.log(`🪣 Created private Supabase bucket "${bucket}"`);
    },

    async save(storedName, stagedPath, mimeType) {
      try {
        await upload(storedName, stagedPath, mimeType);
      } finally {
        await removeQuietly(stagedPath);
      }
    },

    /** Uploads a file kept elsewhere (migration). Already-present objects are fine. */
    async copyIn(storedName, sourcePath, mimeType) {
      try {
        await upload(storedName, sourcePath, mimeType);
      } catch (err) {
        if (!/already exists|duplicate|409/i.test(err.message)) throw err;
      }
    },

    async open(storedName) {
      const { data, error } = await files().download(objectKey(storedName));
      if (error) {
        if (isNotFound(error)) return null;
        throw new Error(`Supabase download failed: ${error.message}`);
      }
      const buffer = Buffer.from(await data.arrayBuffer());
      return { stream: Readable.from(buffer), size: buffer.length };
    },

    async remove(storedName) {
      try {
        const { error } = await files().remove([objectKey(storedName)]);
        if (error && !isNotFound(error)) console.warn(`⚠️ Could not delete ${storedName} from Supabase: ${error.message}`);
      } catch (err) {
        console.warn(`⚠️ Could not delete ${storedName} from Supabase: ${err.message}`);
      }
    },
  };
}

/* --------------------------------- select --------------------------------- */

let instance = null;

/** The configured storage driver (created on first use). */
function getStorage() {
  if (!instance) {
    const driver = String(process.env.STORAGE_DRIVER || 'local').toLowerCase();
    if (driver === 'supabase') instance = createSupabaseStorage();
    else if (driver === 'local') instance = createLocalStorage();
    else throw new Error(`Unknown STORAGE_DRIVER "${driver}" (use "local" or "supabase")`);
  }
  return instance;
}

/** Tests only: pick up changed STORAGE_* env vars. */
const resetStorage = () => {
  instance = null;
};

module.exports = {
  getStorage,
  resetStorage,
  STAGING_DIR,
  supabaseKey,
  createLocalStorage,
  createSupabaseStorage,
};
