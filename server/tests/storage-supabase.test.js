/**
 * STORAGE_DRIVER=supabase, against a local mock of the Supabase Storage REST API
 * (no network, no real project). Checks that uploads land in the private bucket,
 * never on local disk, and are still served only through the API's own checks.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');

const BUCKET = 'webconnect-test';
const KEY = 'test-service-key';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const PDF = Buffer.from('%PDF-1.4\n% stored in supabase\n');

/* ------------------------- mock Supabase Storage API ------------------------ */

const buckets = new Map(); // id -> { id, public, allowed_mime_types, file_size_limit }
const objects = new Map(); // `${bucket}/${key}` -> { body, contentType }
const calls = [];

const mock = express();
mock.use((req, res, next) => {
  calls.push(`${req.method} ${req.path}`);
  if (req.headers.apikey !== KEY || req.headers.authorization !== `Bearer ${KEY}`) {
    return res.status(400).json({ statusCode: '403', error: 'Unauthorized', message: 'Invalid key' });
  }
  return next();
});
mock.get('/storage/v1/bucket/:id', (req, res) => {
  const b = buckets.get(req.params.id);
  if (!b) return res.status(400).json({ statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
  return res.json(b);
});
mock.post('/storage/v1/bucket', express.json(), (req, res) => {
  if (buckets.has(req.body.id)) return res.status(400).json({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
  buckets.set(req.body.id, { ...req.body });
  return res.json({ name: req.body.id });
});
mock.post('/storage/v1/object/:bucket/*', express.raw({ type: () => true, limit: '20mb' }), (req, res) => {
  const id = `${req.params.bucket}/${req.params[0]}`;
  if (!buckets.has(req.params.bucket)) return res.status(400).json({ statusCode: '404', error: 'not_found', message: 'Bucket not found' });
  if (objects.has(id) && req.headers['x-upsert'] !== 'true') {
    return res.status(400).json({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
  }
  objects.set(id, { body: Buffer.from(req.body), contentType: req.headers['content-type'] });
  return res.json({ Id: id, Key: id });
});
mock.get('/storage/v1/object/:bucket/*', (req, res) => {
  const obj = objects.get(`${req.params.bucket}/${req.params[0]}`);
  if (!obj) return res.status(400).json({ statusCode: '404', error: 'not_found', message: 'Object not found' });
  res.setHeader('Content-Type', obj.contentType || 'application/octet-stream');
  return res.send(obj.body);
});
mock.delete('/storage/v1/object/:bucket', express.json(), (req, res) => {
  const removed = [];
  for (const key of req.body.prefixes || []) {
    if (objects.delete(`${req.params.bucket}/${key}`)) removed.push({ name: key });
  }
  return res.json(removed);
});

/* ---------------------------------- setup ---------------------------------- */

let mockServer;
let app;
let server;
let io;
let request;
let mongoose;
let Client;
let UPLOAD_DIR;
let STAGING_DIR;
let storage;
let connectTestDB;
let disconnectTestDB;
let baseUrl;

const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const pathOf = (url) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};
const nextEvent = (socket, event, ms = 1500) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
const localFiles = () => fs.readdirSync(UPLOAD_DIR).filter((n) => n !== '.incoming');

let alice;
let room;
let sock;

beforeAll(async () => {
  await new Promise((resolve) => {
    mockServer = mock.listen(0, '127.0.0.1', resolve);
  });
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_12345';
  process.env.NODE_ENV = 'test';
  process.env.STORAGE_DRIVER = 'supabase';
  process.env.SUPABASE_URL = `http://127.0.0.1:${mockServer.address().port}`;
  process.env.SUPABASE_SECRET_KEY = KEY;
  process.env.SUPABASE_BUCKET = BUCKET;

  ({ app, server, io } = require('../server'));
  request = require('supertest');
  mongoose = require('mongoose');
  ({ io: Client } = require('socket.io-client'));
  ({ UPLOAD_DIR } = require('../utils/files'));
  const storageModule = require('../utils/storage');
  STAGING_DIR = storageModule.STAGING_DIR;
  storage = storageModule.getStorage();
  ({ connectTestDB, disconnectTestDB } = require('./dbHelper'));

  await storage.init();
  await connectTestDB();
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;

  const reg = await api().post('/api/auth/register').send({ username: 'sb_alice', email: 'sb_alice@example.com', password: 'password123' });
  expect(reg.status).toBe(201);
  alice = reg.body;
  room = (await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'sb-room' })).body;
  sock = await new Promise((resolve, reject) => {
    const s = Client(baseUrl, { auth: { token: alice.token }, transports: ['websocket'], forceNew: true, reconnection: false });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
  const joined = nextEvent(sock, 'room_users');
  sock.emit('join_room', { roomId: room._id });
  await joined;
});

afterAll(async () => {
  if (sock?.connected) sock.disconnect();
  if (io) io.close();
  if (disconnectTestDB) await disconnectTestDB();
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
});

/* ---------------------------------- tests ---------------------------------- */

describe('Supabase storage driver', () => {
  test('creates the bucket as private, limited to the allowed file types', () => {
    const bucket = buckets.get(BUCKET);
    expect(bucket).toBeDefined();
    expect(bucket.public).toBe(false);
    expect(bucket.allowed_mime_types).toEqual(expect.arrayContaining(['image/png', 'application/pdf']));
    expect(bucket.allowed_mime_types).not.toContain('text/html');
    expect(bucket.file_size_limit).toBe(10 * 1024 * 1024);
  });

  let msg;
  let storedName;

  test('an attachment goes to the bucket, not to local disk, and is served through a signed URL', async () => {
    const up = await api().post('/api/rooms/upload').set(auth(alice.token)).attach('file', PDF, 'notes.pdf');
    expect(up.status).toBe(201);
    const record = await mongoose.model('Upload').findById(up.body.uploadId);
    storedName = record.storedName;

    const obj = objects.get(`${BUCKET}/attachments/${storedName}`);
    expect(obj).toBeDefined();
    expect(obj.body.equals(PDF)).toBe(true);
    expect(obj.contentType).toBe('application/pdf');
    expect(localFiles()).toHaveLength(0);
    expect(fs.readdirSync(STAGING_DIR)).toHaveLength(0);

    const got = nextEvent(sock, 'receive_message');
    sock.emit('send_message', { roomId: room._id, uploadId: up.body.uploadId });
    msg = await got;
    expect(msg.fileUrl).toMatch(/\/files\/[a-f0-9]{24}\?exp=\d+&sig=/);
    expect(msg.fileUrl).not.toContain('127.0.0.1:' + mockServer.address().port);

    const file = await api().get(pathOf(msg.fileUrl)).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(file.status).toBe(200);
    expect(file.body.equals(PDF)).toBe(true);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toMatch(/^attachment;/);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
  });

  test('a tampered signature never reaches storage', async () => {
    const before = calls.length;
    const bad = pathOf(msg.fileUrl).replace(/sig=[^&]+/, 'sig=deadbeef');
    expect((await api().get(bad)).status).toBe(403);
    expect(calls.length).toBe(before);
  });

  test('a file missing from the bucket gives 404, not a server error', async () => {
    const saved = objects.get(`${BUCKET}/attachments/${storedName}`);
    objects.delete(`${BUCKET}/attachments/${storedName}`);
    const res = await api().get(pathOf(msg.fileUrl));
    expect(res.status).toBe(404);
    objects.set(`${BUCKET}/attachments/${storedName}`, saved);
  });

  test('deleting the message deletes the object from the bucket', async () => {
    const deleted = nextEvent(sock, 'message_deleted');
    sock.emit('delete_message', { messageId: msg._id });
    expect(await deleted).not.toBeNull();
    await new Promise((r) => setTimeout(r, 100));
    expect(objects.has(`${BUCKET}/attachments/${storedName}`)).toBe(false);
    expect((await api().get(pathOf(msg.fileUrl))).status).toBe(404);
  });

  test('a file that fails content checks never reaches the bucket', async () => {
    const before = objects.size;
    const res = await api().post('/api/rooms/upload').set(auth(alice.token)).attach('file', Buffer.from('<script>x</script>'), 'a.png');
    expect(res.status).toBe(400);
    expect(objects.size).toBe(before);
    expect(fs.readdirSync(STAGING_DIR)).toHaveLength(0);
  });

  test('avatars are stored under avatars/ and served publicly by the API', async () => {
    const ok = await api().post('/api/auth/avatar').set(auth(alice.token)).attach('avatar', PNG, 'me.png');
    expect(ok.status).toBe(201);
    const name = new URL(ok.body.avatarUrl).pathname.split('/').pop();
    expect(objects.get(`${BUCKET}/avatars/${name}`)?.body.equals(PNG)).toBe(true);
    expect(localFiles()).toHaveLength(0);

    const served = await api().get(`/uploads/${name}`);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(Buffer.from(served.body).equals(PNG)).toBe(true);
    expect((await api().get('/uploads/avatar-00000000000000000000000000000000.png')).status).toBe(404);
  });

  test('copyIn (used by the migration script) tolerates objects already in the bucket', async () => {
    const src = path.join(UPLOAD_DIR, '.incoming', 'migrate-src.pdf');
    fs.writeFileSync(src, PDF);
    const name = 'file-0123456789abcdef0123456789abcdef.pdf';
    await storage.copyIn(name, src, 'application/pdf');
    await storage.copyIn(name, src, 'application/pdf');
    expect(objects.get(`${BUCKET}/attachments/${name}`).body.equals(PDF)).toBe(true);
    fs.unlinkSync(src);
  });

  test('refuses to start against a public bucket', async () => {
    buckets.set('public-bucket', { id: 'public-bucket', public: true });
    const { createSupabaseStorage } = require('../utils/storage');
    const pub = createSupabaseStorage({ ...process.env, SUPABASE_BUCKET: 'public-bucket' });
    await expect(pub.init()).rejects.toThrow(/PUBLIC/);
  });

  test('a wrong key is reported at startup', async () => {
    const { createSupabaseStorage } = require('../utils/storage');
    const bad = createSupabaseStorage({ ...process.env, SUPABASE_SECRET_KEY: 'wrong' });
    await expect(bad.init()).rejects.toThrow(/Cannot reach Supabase Storage/);
  });

  test('rejects stored names that could escape their folder', async () => {
    await expect(storage.open('../etc/passwd')).rejects.toThrow(/Invalid stored file name/);
    await expect(storage.open('file-abc/../../x.pdf')).rejects.toThrow(/Invalid stored file name/);
  });
});

describe('storage configuration checks', () => {
  const { checkSecurityConfig } = require('../config/security');
  const base = { JWT_SECRET: 'x'.repeat(48), NODE_ENV: 'development' };

  test('supabase needs a URL and a key', () => {
    const { errors } = checkSecurityConfig({ ...base, STORAGE_DRIVER: 'supabase' });
    expect(errors.join(' ')).toMatch(/SUPABASE_URL/);
    expect(errors.join(' ')).toMatch(/SUPABASE_SECRET_KEY/);
  });

  test('supabase URL must be https outside local development', () => {
    const env = { ...base, STORAGE_DRIVER: 'supabase', SUPABASE_URL: 'http://abc.supabase.co', SUPABASE_SECRET_KEY: `sb_secret_${'a'.repeat(40)}` };
    expect(checkSecurityConfig(env).errors.join(' ')).toMatch(/https/);
    expect(checkSecurityConfig({ ...env, SUPABASE_URL: 'https://abc.supabase.co' }).errors).toHaveLength(0);
  });

  test('placeholder URLs and keys, and the public key, are rejected', () => {
    const ok = { ...base, STORAGE_DRIVER: 'supabase', SUPABASE_URL: 'https://abc.supabase.co' };
    expect(checkSecurityConfig({ ...ok, SUPABASE_URL: 'https://<project-ref>.supabase.co', SUPABASE_SECRET_KEY: `sb_secret_${'a'.repeat(40)}` }).errors.join(' ')).toMatch(/not a valid URL/);
    expect(checkSecurityConfig({ ...ok, SUPABASE_SECRET_KEY: 'your-secret-key' }).errors.join(' ')).toMatch(/placeholder/);
    expect(checkSecurityConfig({ ...ok, SUPABASE_SECRET_KEY: `sb_publishable_${'a'.repeat(40)}` }).errors.join(' ')).toMatch(/public/);
    const anonJwt = ['e30', Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url'), 'x'.repeat(43)].join('.');
    expect(checkSecurityConfig({ ...ok, SUPABASE_SECRET_KEY: anonJwt }).errors.join(' ')).toMatch(/public/);
  });

  test('unknown drivers are rejected; local disk in production is warned about', () => {
    expect(checkSecurityConfig({ ...base, STORAGE_DRIVER: 's3' }).errors.join(' ')).toMatch(/STORAGE_DRIVER/);
    const prod = checkSecurityConfig({ ...base, NODE_ENV: 'production' });
    expect(prod.warnings.join(' ')).toMatch(/ephemeral/);
  });
});
