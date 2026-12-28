/**
 * Phase 2 security regression suite: uploads & file serving (H4, H8, M3, M4),
 * socket abuse limits (H5), whiteboard bounds (H6), payload validation (H7),
 * production config (M6).
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_12345';
process.env.NODE_ENV = 'test';

const fs = require('fs');
const path = require('path');
const { io: Client } = require('socket.io-client');
const request = require('supertest');
const mongoose = require('mongoose');
const { app, server } = require('../server');
const { connectTestDB, disconnectTestDB } = require('./dbHelper');
const { UPLOAD_DIR } = require('../utils/files');
const { checkSecurityConfig } = require('../config/security');

let baseUrl;
const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const PDF = Buffer.from('%PDF-1.4\n% test document\n');

const nextEvent = (socket, event, ms = 600) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve(null);
    }, ms);
    function handler(data) {
      clearTimeout(timer);
      resolve(data);
    }
    socket.once(event, handler);
  });

const sockets = [];
const connect = (token) =>
  new Promise((resolve, reject) => {
    const s = Client(baseUrl, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
    s.once('connect', () => {
      sockets.push(s);
      resolve(s);
    });
    s.once('connect_error', reject);
  });

const register = async (username) => {
  const res = await api()
    .post('/api/auth/register')
    .send({ username, email: `${username}@example.com`, password: 'password123' });
  expect(res.status).toBe(201);
  return res.body;
};

const join = async (socket, roomId) => {
  const confirmed = nextEvent(socket, 'room_users');
  socket.emit('join_room', { roomId });
  return confirmed;
};

const uploadFile = (token, buffer, filename, contentType = 'application/octet-stream') =>
  api().post('/api/rooms/upload').set(auth(token)).attach('file', buffer, { filename, contentType });

/** Path + query of a signed absolute URL, for supertest. */
const pathOf = (url) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};

let alice;
let bob;
let eve;
let room;
let aliceSock;
let bobSock;
let eveSock;

beforeAll(async () => {
  await connectTestDB();
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;

  alice = await register('p2_alice');
  bob = await register('p2_bob');
  eve = await register('p2_eve');

  room = (await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'p2-private', isPrivate: true, password: 'p2-password' })).body;
  await api().post(`/api/rooms/${room._id}/verify`).set(auth(bob.token)).send({ password: 'p2-password' });

  aliceSock = await connect(alice.token);
  bobSock = await connect(bob.token);
  eveSock = await connect(eve.token);
  await join(aliceSock, room._id);
  await join(bobSock, room._id);
});

afterAll(async () => {
  sockets.forEach((s) => s.connected && s.disconnect());
  await disconnectTestDB();
  await new Promise((resolve) => server.close(resolve));
});

describe('H4: attachments are referenced by server-issued upload id only', () => {
  test('a client-supplied fileUrl is ignored', async () => {
    const got = nextEvent(bobSock, 'receive_message');
    aliceSock.emit('send_message', {
      roomId: room._id,
      content: 'see attachment',
      fileUrl: 'https://evil.example/invoice.pdf.exe',
      fileName: 'invoice.pdf',
      fileType: 'application/pdf',
    });
    const msg = await got;
    expect(msg.content).toBe('see attachment');
    expect(msg.fileUrl).toBe('');
    expect(msg.fileName).toBe('');
    const stored = await mongoose.model('Message').findById(msg._id);
    expect(stored.fileUrl).toBe('');
  });

  test('a file-only message with a spoofed fileUrl is not created at all', async () => {
    const got = nextEvent(bobSock, 'receive_message');
    aliceSock.emit('send_message', { roomId: room._id, fileUrl: 'https://evil.example/x.png', fileType: 'image/png' });
    expect(await got).toBeNull();
  });

  test('upload returns an id, not a public URL; the message gets server-side name/type and a signed URL', async () => {
    const up = await uploadFile(alice.token, PNG, 'cat.png', 'text/html');
    expect(up.status).toBe(201);
    expect(up.body.uploadId).toBeDefined();
    expect(up.body.fileUrl).toBeUndefined();
    expect(up.body.fileType).toBe('image/png'); // detected from bytes, not the client header

    const got = nextEvent(bobSock, 'receive_message');
    aliceSock.emit('send_message', { roomId: room._id, uploadId: up.body.uploadId, fileName: 'evil.exe', fileType: 'text/html' });
    const msg = await got;
    expect(msg.fileName).toBe('cat.png');
    expect(msg.fileType).toBe('image/png');
    expect(msg.fileUrl).toMatch(/\/files\/[a-f0-9]{24}\?exp=\d+&sig=/);

    const file = await api().get(pathOf(msg.fileUrl));
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['content-security-policy']).toContain('sandbox');
  });

  test("cannot attach someone else's upload, or reuse an upload twice", async () => {
    const up = await uploadFile(alice.token, PNG, 'mine.png');
    const stolen = nextEvent(aliceSock, 'receive_message');
    const eveRoom = (await api().post('/api/rooms').set(auth(eve.token)).send({ name: 'p2-eve-room' })).body;
    await join(eveSock, eveRoom._id);
    const eveSaw = nextEvent(eveSock, 'receive_message');
    eveSock.emit('send_message', { roomId: eveRoom._id, uploadId: up.body.uploadId });
    expect(await eveSaw).toBeNull();
    bobSock.emit('send_message', { roomId: room._id, uploadId: up.body.uploadId });
    expect(await stolen).toBeNull();

    const first = nextEvent(bobSock, 'receive_message');
    aliceSock.emit('send_message', { roomId: room._id, uploadId: up.body.uploadId });
    expect((await first).fileName).toBe('mine.png');

    const second = nextEvent(bobSock, 'receive_message');
    aliceSock.emit('send_message', { roomId: room._id, uploadId: up.body.uploadId });
    expect(await second).toBeNull();
  });
});

describe('H8: attachments are private, expiring, and deleted with their message', () => {
  let msg;

  beforeAll(async () => {
    const up = await uploadFile(alice.token, PDF, 'report.pdf');
    const got = nextEvent(bobSock, 'receive_message');
    aliceSock.emit('send_message', { roomId: room._id, uploadId: up.body.uploadId });
    msg = await got;
  });

  test('files are not reachable through the old static /uploads path', async () => {
    const upload = await mongoose.model('Upload').findById(msg.upload);
    expect((await api().get(`/uploads/${upload.storedName}`)).status).toBe(404);
  });

  test('tampered or expired signatures are rejected', async () => {
    const u = new URL(msg.fileUrl);
    const sig = u.searchParams.get('sig');
    const tampered = `${u.pathname}?exp=${u.searchParams.get('exp')}&sig=${sig.slice(0, -2)}xx`;
    expect((await api().get(tampered)).status).toBe(403);
    expect((await api().get(`${u.pathname}?exp=1000&sig=${sig}`)).status).toBe(403);
    expect((await api().get(u.pathname)).status).toBe(403);
  });

  test('non-image files are forced to download', async () => {
    const res = await api().get(pathOf(msg.fileUrl));
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
  });

  test('fresh URLs are issued only to users who can see the message', async () => {
    expect((await api().get(`/api/files/${msg.upload}/url`).set(auth(eve.token))).status).toBe(404);
    const ok = await api().get(`/api/files/${msg.upload}/url`).set(auth(bob.token));
    expect(ok.status).toBe(200);
    expect(ok.body.fileUrl).toMatch(/\/files\//);
  });

  test('an uploaded but unsent file cannot be fetched by anyone', async () => {
    const up = await uploadFile(alice.token, PNG, 'unsent.png');
    expect((await api().get(`/api/files/${up.body.uploadId}/url`).set(auth(alice.token))).status).toBe(404);
  });

  test('deleting the message deletes the file and scrubs it from every payload', async () => {
    const upload = await mongoose.model('Upload').findById(msg.upload);
    const filePath = path.join(UPLOAD_DIR, upload.storedName);
    expect(fs.existsSync(filePath)).toBe(true);

    const deleted = nextEvent(bobSock, 'message_deleted');
    aliceSock.emit('delete_message', { messageId: msg._id });
    const payload = await deleted;
    expect(payload.fileUrl).toBe('');
    expect(payload.upload).toBeNull();

    expect(fs.existsSync(filePath)).toBe(false);
    expect((await api().get(pathOf(msg.fileUrl))).status).toBe(404);
    const history = await api().get(`/api/rooms/${room._id}/messages`).set(auth(bob.token));
    expect(JSON.stringify(history.body)).not.toContain(String(msg.upload));
  });

  test('deleting a room deletes its files', async () => {
    const tmpRoom = (await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'p2-temp' })).body;
    await join(aliceSock, tmpRoom._id);
    const up = await uploadFile(alice.token, PNG, 'temp.png');
    const got = nextEvent(aliceSock, 'receive_message');
    aliceSock.emit('send_message', { roomId: tmpRoom._id, uploadId: up.body.uploadId });
    await got;
    const upload = await mongoose.model('Upload').findById(up.body.uploadId);
    const filePath = path.join(UPLOAD_DIR, upload.storedName);
    expect(fs.existsSync(filePath)).toBe(true);

    expect((await api().delete(`/api/rooms/${tmpRoom._id}`).set(auth(alice.token))).status).toBe(200);
    expect(fs.existsSync(filePath)).toBe(false);
    await join(aliceSock, room._id);
  });

  test('daily upload quota is enforced', async () => {
    const quotaUser = await register('p2_quota');
    await mongoose.model('Upload').create({
      owner: quotaUser._id,
      kind: 'attachment',
      storedName: 'file-quota-filler.bin',
      mimeType: 'application/zip',
      size: 200 * 1024 * 1024,
      deletedAt: new Date(), // deleted uploads still count for 24h
    });
    const res = await uploadFile(quotaUser.token, PNG, 'one-more.png');
    expect(res.status).toBe(429);
  });
});

describe('M3/M4: content verification and avatars', () => {
  test('HTML disguised as an image is rejected and not left on disk', async () => {
    const before = fs.readdirSync(UPLOAD_DIR).length;
    const res = await uploadFile(bob.token, Buffer.from('<script>alert(1)</script>'), 'a.png', 'image/png');
    expect(res.status).toBe(400);
    expect(fs.readdirSync(UPLOAD_DIR).length).toBe(before);
  });

  test('disallowed extensions are rejected', async () => {
    for (const name of ['x.html', 'x.svg', 'x.exe', 'x.js', 'noext']) {
      expect((await uploadFile(bob.token, PNG, name)).status).toBe(400);
    }
  });

  test('avatars must be real images', async () => {
    const pdf = await api().post('/api/auth/avatar').set(auth(bob.token)).attach('avatar', PDF, 'x.pdf');
    expect(pdf.status).toBe(400);
    const ok = await api().post('/api/auth/avatar').set(auth(bob.token)).attach('avatar', PNG, 'me.png');
    expect(ok.status).toBe(201);
    expect(ok.body.avatarUrl).toMatch(/\/uploads\/avatar-[a-f0-9]{32}\.png$/);

    const served = await api().get(new URL(ok.body.avatarUrl).pathname);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');

    expect((await api().put('/api/auth/profile').set(auth(bob.token)).send({ avatar: ok.body.avatarUrl })).status).toBe(200);
    // Another user cannot claim Bob's avatar file, and nobody can set an external URL.
    expect((await api().put('/api/auth/profile').set(auth(eve.token)).send({ avatar: ok.body.avatarUrl })).status).toBe(400);
    expect((await api().put('/api/auth/profile').set(auth(eve.token)).send({ avatar: 'https://tracker.example/p.gif' })).status).toBe(400);
  });
});

describe('H5: socket abuse limits', () => {
  test('message floods are throttled and the client is told', async () => {
    const spammer = await register('p2_spammer');
    const s = await connect(spammer.token);
    const spamRoom = (await api().post('/api/rooms').set(auth(spammer.token)).send({ name: 'p2-spam' })).body;
    await join(s, spamRoom._id);
    const limited = nextEvent(s, 'rate_limited', 2000);
    for (let i = 0; i < 40; i++) s.emit('send_message', { roomId: spamRoom._id, content: `spam ${i}` });
    expect((await limited).event).toBe('send_message');
    await wait(500);
    const stored = await mongoose.model('Message').countDocuments({ room: spamRoom._id });
    expect(stored).toBeLessThanOrEqual(12);
  });

  test('sustained floods get the socket disconnected', async () => {
    const flooder = await register('p2_flooder');
    const s = await connect(flooder.token);
    const dropped = nextEvent(s, 'disconnect', 3000);
    for (let i = 0; i < 200; i++) s.emit('pin_message', { messageId: '0'.repeat(24) });
    expect(await dropped).not.toBeNull();
  });

  test('a user cannot open unlimited connections', async () => {
    const many = await register('p2_many');
    const opened = [];
    for (let i = 0; i < 10; i++) opened.push(await connect(many.token));
    await expect(connect(many.token)).rejects.toThrow(/Too many open connections/);
    opened.forEach((s) => s.disconnect());
  });

  test('oversized socket payloads are dropped without harming the server', async () => {
    const big = await register('p2_big');
    const s = await connect(big.token);
    const dropped = nextEvent(s, 'disconnect', 3000);
    s.emit('send_message', { roomId: room._id, content: 'x'.repeat(400 * 1024) });
    expect(await dropped).not.toBeNull();
    expect((await api().get('/api/health')).status).toBe(200);
  });
});

describe('H6: whiteboard bounds and ownership', () => {
  const stroke = (owner, n, extra = {}) => ({
    id: `${owner}-${Date.now()}-${n}`,
    tool: 'pen',
    color: '#ff0000',
    size: 3,
    points: [{ x: 1, y: 1 }, { x: 2, y: 2 }],
    ...extra,
  });

  test('strokes are rebuilt from whitelisted fields with a server-set owner', async () => {
    const got = nextEvent(bobSock, 'whiteboard_draw');
    aliceSock.emit('whiteboard_draw', { roomId: room._id, stroke: stroke(alice._id, 1, { userId: bob._id, evil: '<img>', color: 'url(javascript:1)' }) });
    const { stroke: s } = await got;
    expect(s.userId).toBe(alice._id);
    expect(s.evil).toBeUndefined();
    expect(s.color).toBe('#ffffff');
  });

  test('invalid, oversized or impersonating strokes are rejected', async () => {
    const bad = [
      stroke(bob._id, 2), // id claims to be Bob's
      stroke(alice._id, 3, { tool: 'flamethrower' }),
      stroke(alice._id, 4, { points: Array.from({ length: 5001 }, (_, i) => ({ x: i, y: i })) }),
      stroke(alice._id, 5, { points: [{ x: 'NaN', y: 1 }] }),
      { id: `${alice._id}-t`, tool: 'text', text: '', x: 1, y: 1 },
    ];
    for (const b of bad) {
      const got = nextEvent(bobSock, 'whiteboard_draw', 300);
      aliceSock.emit('whiteboard_draw', { roomId: room._id, stroke: b });
      expect(await got).toBeNull();
    }
  });

  test("undo cannot remove another user's stroke", async () => {
    const mine = stroke(bob._id, 6);
    const drawn = nextEvent(aliceSock, 'whiteboard_draw');
    bobSock.emit('whiteboard_draw', { roomId: room._id, stroke: mine });
    await drawn;

    const undone = nextEvent(bobSock, 'whiteboard_undo', 400);
    aliceSock.emit('whiteboard_undo', { roomId: room._id, odStrokeId: mine.id });
    expect(await undone).toBeNull();

    const state = nextEvent(bobSock, 'whiteboard_state_sync');
    bobSock.emit('whiteboard_state_request', { roomId: room._id });
    expect((await state).strokes.some((s) => s.id === mine.id)).toBe(true);
  });

  test('only the room creator can clear the board', async () => {
    const cleared = nextEvent(aliceSock, 'whiteboard_clear', 400);
    bobSock.emit('whiteboard_clear', { roomId: room._id });
    expect(await cleared).toBeNull();

    const byCreator = nextEvent(bobSock, 'whiteboard_clear');
    aliceSock.emit('whiteboard_clear', { roomId: room._id });
    expect(await byCreator).not.toBeNull();
  });
});

describe('H7: relayed payloads are validated and rebuilt', () => {
  test('malformed call offers are not relayed; valid ones are stripped to {type, sdp}', async () => {
    const none = nextEvent(bobSock, 'incoming_call', 400);
    aliceSock.emit('call_user', { recipientId: bob._id, offer: { type: 'answer', sdp: 'x' } });
    aliceSock.emit('call_user', { recipientId: bob._id, offer: { type: 'offer', sdp: 'x'.repeat(40000) } });
    expect(await none).toBeNull();

    await wait(1100); // let the call bucket refill
    const ring = nextEvent(bobSock, 'incoming_call');
    aliceSock.emit('call_user', { recipientId: bob._id, offer: { type: 'offer', sdp: 'v=0', extra: 'x' }, callType: 'audio' });
    const call = await ring;
    expect(call.offer).toEqual({ type: 'offer', sdp: 'v=0' });
    expect(call.from._id).toBe(alice._id);
  });

  test('DM typing events cannot be broadcast into a room channel', async () => {
    const leak = nextEvent(bobSock, 'user_typing_dm', 400);
    eveSock.emit('typing_dm', { recipientId: room._id });
    expect(await leak).toBeNull();
  });
});

describe('Legacy attachment migration', () => {
  const { migrateLegacyAttachments } = require('../utils/maintenance');

  test('old public-URL attachments move to signed URLs; files failing today\'s checks are never served', async () => {
    const Message = mongoose.model('Message');
    fs.writeFileSync(path.join(UPLOAD_DIR, 'file-1700000000000-111.pdf'), PDF);
    fs.writeFileSync(path.join(UPLOAD_DIR, 'file-1700000000000-222.png'), Buffer.from('<html>not an image</html>'));

    const good = await Message.collection.insertOne({
      room: new mongoose.Types.ObjectId(room._id), sender: new mongoose.Types.ObjectId(alice._id),
      content: '', fileUrl: 'http://old-host:5000/uploads/file-1700000000000-111.pdf', fileName: 'old.pdf',
      fileType: 'application/pdf', isDeleted: false, reactions: [], readBy: [], starredBy: [], createdAt: new Date(),
    });
    const bad = await Message.collection.insertOne({
      room: new mongoose.Types.ObjectId(room._id), sender: new mongoose.Types.ObjectId(alice._id),
      content: '', fileUrl: 'http://old-host:5000/uploads/file-1700000000000-222.png', fileName: 'x.png',
      fileType: 'image/png', isDeleted: false, reactions: [], readBy: [], starredBy: [], createdAt: new Date(),
    });

    await migrateLegacyAttachments();
    await migrateLegacyAttachments(); // idempotent

    const migrated = await Message.findById(good.insertedId);
    expect(migrated.upload).not.toBeNull();
    const json = migrated.toJSON();
    expect(json.fileUrl).toMatch(/\/files\/[a-f0-9]{24}\?exp=/);
    expect((await api().get(pathOf(json.fileUrl))).status).toBe(200);
    expect(await mongoose.model('Upload').countDocuments({ storedName: 'file-1700000000000-111.pdf' })).toBe(1);

    const rejected = await Message.findById(bad.insertedId);
    expect(rejected.upload).toBeNull();
    expect((await api().get('/uploads/file-1700000000000-222.png')).status).toBe(404);
  });
});

describe('M6: production configuration', () => {
  const prod = { NODE_ENV: 'production', JWT_SECRET: 'a'.repeat(64), MONGO_URI: 'mongodb://x', CLIENT_URL: 'https://app.example.com' };

  test('PUBLIC_API_URL is required and must be https', () => {
    expect(checkSecurityConfig(prod).errors.join(' ')).toMatch(/PUBLIC_API_URL/);
    expect(checkSecurityConfig({ ...prod, PUBLIC_API_URL: 'http://api.example.com' }).errors.join(' ')).toMatch(/https/);
    expect(checkSecurityConfig({ ...prod, PUBLIC_API_URL: 'https://api.example.com' }).errors).toEqual([]);
  });

  test('TRUST_PROXY must be a hop count', () => {
    expect(checkSecurityConfig({ ...prod, PUBLIC_API_URL: 'https://a.example', TRUST_PROXY: 'true' }).errors.join(' ')).toMatch(/TRUST_PROXY/);
  });
});
