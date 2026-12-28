/**
 * Security regression suite. Every test here reproduces an attack from
 * SECURITY_AUDIT.md and asserts it is now blocked. Do not delete a test
 * without replacing the protection it covers.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_12345';
process.env.NODE_ENV = 'test';

const { io: Client } = require('socket.io-client');
const request = require('supertest');
const mongoose = require('mongoose');
const { app, server } = require('../server');
const { connectTestDB, disconnectTestDB } = require('./dbHelper');

let baseUrl;
const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Resolves with the event payload, or `null` if it does not arrive within `ms`. */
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

const connect = (token) =>
  new Promise((resolve, reject) => {
    const s = Client(baseUrl, { auth: { token }, transports: ['websocket'], forceNew: true });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });

const register = async (username) => {
  const res = await api()
    .post('/api/auth/register')
    .send({ username, email: `${username}@example.com`, password: 'password123' });
  expect(res.status).toBe(201);
  return res.body;
};

/** Joins and waits for the server to confirm via room_users. */
const join = async (socket, roomId) => {
  const confirmed = nextEvent(socket, 'room_users');
  socket.emit('join_room', { roomId });
  return confirmed;
};

const sockets = [];

let owner;
let outsider;
let member;
let privateRoom;
let publicRoom;
let ownerSock;
let outsiderSock;

beforeAll(async () => {
  await connectTestDB();
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;

  owner = await register('sec_owner');
  outsider = await register('sec_outsider');
  member = await register('sec_member');

  privateRoom = (
    await api().post('/api/rooms').set(auth(owner.token)).send({ name: 'sec-private', isPrivate: true, password: 'correct-horse' })
  ).body;
  publicRoom = (await api().post('/api/rooms').set(auth(owner.token)).send({ name: 'sec-public' })).body;

  ownerSock = await connect(owner.token);
  outsiderSock = await connect(outsider.token);
  sockets.push(ownerSock, outsiderSock);

  await join(ownerSock, privateRoom._id);
  const sent = nextEvent(ownerSock, 'receive_message');
  ownerSock.emit('send_message', { roomId: privateRoom._id, content: 'TOP SECRET plans' });
  expect((await sent).content).toBe('TOP SECRET plans');
});

afterAll(async () => {
  sockets.forEach((s) => s.connected && s.disconnect());
  await disconnectTestDB();
  await new Promise((resolve) => server.close(resolve));
});

describe('C0: malformed socket events cannot crash the server', () => {
  test.each([
    'typing', 'stop_typing', 'join_room', 'send_message', 'send_direct_message', 'edit_message',
    'delete_message', 'react_message', 'pin_message', 'mark_messages_read', 'whiteboard_draw',
    'whiteboard_undo', 'whiteboard_state_request', 'call_user', 'typing_dm',
  ])('%s with no / garbage payload', async (event) => {
    outsiderSock.emit(event);
    outsiderSock.emit(event, null);
    outsiderSock.emit(event, 'a string');
    outsiderSock.emit(event, { roomId: { $gt: '' }, messageId: ['x'], recipientId: { $ne: null }, content: 42 });
    await wait(50);
    const health = await api().get('/api/health');
    expect(health.status).toBe(200);
    expect(outsiderSock.connected).toBe(true);
  });
});

describe('C1: private rooms are enforced by the server', () => {
  test('REST: outsider cannot read, search, list pins or members', async () => {
    const id = privateRoom._id;
    for (const path of [`/api/rooms/${id}/messages`, `/api/rooms/${id}/messages/search?q=SECRET`, `/api/rooms/${id}/pinned`, `/api/rooms/${id}/members`]) {
      const res = await api().get(path).set(auth(outsider.token));
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toContain('TOP SECRET');
    }
  });

  test('room list exposes no password hash or member ids, and reports access', async () => {
    const res = await api().get('/api/rooms').set(auth(outsider.token));
    const room = res.body.find((r) => r._id === privateRoom._id);
    expect(room.password).toBeUndefined();
    expect(room.members).toBeUndefined();
    expect(room.hasAccess).toBe(false);
    const own = (await api().get('/api/rooms').set(auth(owner.token))).body.find((r) => r._id === privateRoom._id);
    expect(own.hasAccess).toBe(true);
  });

  test('socket: outsider cannot join, post, type or read the whiteboard', async () => {
    const denied = nextEvent(outsiderSock, 'room_access_denied');
    outsiderSock.emit('join_room', { roomId: privateRoom._id });
    expect(await denied).toEqual({ roomId: privateRoom._id });

    const leak = nextEvent(ownerSock, 'receive_message');
    const typing = nextEvent(ownerSock, 'user_typing');
    outsiderSock.emit('send_message', { roomId: privateRoom._id, content: 'intruder' });
    outsiderSock.emit('typing', { roomId: privateRoom._id });
    expect(await leak).toBeNull();
    expect(await typing).toBeNull();

    const wb = nextEvent(outsiderSock, 'whiteboard_state_sync');
    outsiderSock.emit('whiteboard_state_request', { roomId: privateRoom._id });
    expect(await wb).toBeNull();

    const drawn = nextEvent(ownerSock, 'whiteboard_draw');
    outsiderSock.emit('whiteboard_draw', { roomId: privateRoom._id, stroke: { id: 'evil', points: [] } });
    expect(await drawn).toBeNull();
  });

  test('cannot send into a room without joining it, or into another user\'s DM channel', async () => {
    const memberSock = await connect(member.token);
    sockets.push(memberSock);
    const dmLeak = nextEvent(memberSock, 'receive_message');
    outsiderSock.emit('send_message', { roomId: publicRoom._id, content: 'not joined' });
    outsiderSock.emit('send_message', { roomId: member._id, content: 'spoof into personal channel' });
    expect(await dmLeak).toBeNull();
    const count = await mongoose.model('Message').countDocuments({ content: { $in: ['not joined', 'spoof into personal channel'] } });
    expect(count).toBe(0);
  });

  test('correct password grants server-side membership; wrong one does not', async () => {
    const bad = await api().post(`/api/rooms/${privateRoom._id}/verify`).set(auth(member.token)).send({ password: 'nope' });
    expect(bad.status).toBe(401);
    expect((await api().get(`/api/rooms/${privateRoom._id}/messages`).set(auth(member.token))).status).toBe(403);

    const ok = await api().post(`/api/rooms/${privateRoom._id}/verify`).set(auth(member.token)).send({ password: 'correct-horse' });
    expect(ok.status).toBe(200);
    const msgs = await api().get(`/api/rooms/${privateRoom._id}/messages`).set(auth(member.token));
    expect(msgs.status).toBe(200);
    expect(msgs.body.some((m) => m.content === 'TOP SECRET plans')).toBe(true);
  });

  test('leaving a private room revokes access', async () => {
    const left = await api().post(`/api/rooms/${privateRoom._id}/leave`).set(auth(member.token));
    expect(left.status).toBe(200);
    expect((await api().get(`/api/rooms/${privateRoom._id}/messages`).set(auth(member.token))).status).toBe(403);
    // Re-grant for later tests.
    await api().post(`/api/rooms/${privateRoom._id}/verify`).set(auth(member.token)).send({ password: 'correct-horse' });
  });

  test('changing the password revokes existing members and kicks their live sockets', async () => {
    const memberSock = await connect(member.token);
    sockets.push(memberSock);
    await join(memberSock, privateRoom._id);

    const revoked = nextEvent(memberSock, 'room_access_revoked');
    const upd = await api()
      .put(`/api/rooms/${privateRoom._id}`)
      .set(auth(owner.token))
      .send({ isPrivate: true, password: 'battery-staple' });
    expect(upd.status).toBe(200);
    expect(await revoked).toEqual({ roomId: privateRoom._id, reason: 'password_changed' });

    expect((await api().get(`/api/rooms/${privateRoom._id}/messages`).set(auth(member.token))).status).toBe(403);
    const leak = nextEvent(ownerSock, 'receive_message');
    memberSock.emit('send_message', { roomId: privateRoom._id, content: 'still here?' });
    expect(await leak).toBeNull();
    // Owner keeps access.
    expect((await api().get(`/api/rooms/${privateRoom._id}/messages`).set(auth(owner.token))).status).toBe(200);
  });

  test('room password brute force is rate limited per user and room', async () => {
    const victimRoom = (
      await api().post('/api/rooms').set(auth(owner.token)).send({ name: 'sec-bruteforce', isPrivate: true, password: 'long-password-1' })
    ).body;
    const statuses = [];
    for (let i = 0; i < 7; i++) {
      statuses.push((await api().post(`/api/rooms/${victimRoom._id}/verify`).set(auth(outsider.token)).send({ password: `guess-${i}` })).status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429]);
  });

  test('private rooms need a password of at least 8 characters', async () => {
    const res = await api().post('/api/rooms').set(auth(owner.token)).send({ name: 'weak', isPrivate: true, password: 'abc' });
    expect(res.status).toBe(400);
  });
});

describe('C2: no regex injection in auth or search', () => {
  test('".*" as a login identifier matches nobody', async () => {
    const res = await api().post('/api/auth/login').send({ email: '.*', password: 'password123' });
    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });

  test('NoSQL operator objects are rejected', async () => {
    const res = await api().post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
  });

  test('usernames with dots work exactly and case-insensitively; look-alikes are distinct', async () => {
    const reg = await api().post('/api/auth/register').send({ username: 'a.b', email: 'adotb@example.com', password: 'password123' });
    expect(reg.status).toBe(201);
    expect((await api().post('/api/auth/login').send({ email: 'A.B', password: 'password123' })).status).toBe(200);
    // "a.b" must not block "axb" (it would have as a regex).
    expect((await api().post('/api/auth/register').send({ username: 'axb', email: 'axb@example.com', password: 'password123' })).status).toBe(201);
    // Case-insensitive uniqueness still holds.
    expect((await api().post('/api/auth/register').send({ username: 'A.B', email: 'other@example.com', password: 'password123' })).status).toBe(400);
  });

  test('invalid usernames are rejected', async () => {
    for (const username of ['a+b', 'has space', '.*', 'x'.repeat(33), '<script>']) {
      const res = await api().post('/api/auth/register').send({ username, email: `${Date.now()}@example.com`, password: 'password123' });
      expect(res.status).toBe(400);
    }
  });

  test('login errors do not reveal whether the account exists', async () => {
    const unknown = await api().post('/api/auth/login').send({ email: 'nobody@example.com', password: 'password123' });
    const wrongPw = await api().post('/api/auth/login').send({ email: 'sec_owner@example.com', password: 'wrongpassword' });
    expect(unknown.status).toBe(401);
    expect(wrongPw.status).toBe(401);
    expect(unknown.body.message).toBe(wrongPw.body.message);
  });

  test('search treats regex metacharacters literally', async () => {
    const res = await api().get(`/api/rooms/${privateRoom._id}/messages/search?q=${encodeURIComponent('.*')}`).set(auth(owner.token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(0);
    const long = await api().get(`/api/rooms/${privateRoom._id}/messages/search?q=${'a'.repeat(101)}`).set(auth(owner.token));
    expect(long.status).toBe(400);
  });
});

describe('H1-H3: message-level authorization and data exposure', () => {
  let dmId;

  beforeAll(async () => {
    const memberSock = await connect(member.token);
    sockets.push(memberSock);
    const got = nextEvent(memberSock, 'receive_direct_message');
    ownerSock.emit('send_direct_message', { recipientId: member._id, content: 'private DM: code 1234' });
    dmId = (await got)._id;
  });

  test('H1: outsider cannot read a DM thread by id', async () => {
    const res = await api().get(`/api/rooms/messages/${dmId}/replies`).set(auth(outsider.token));
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('1234');
    const ok = await api().get(`/api/rooms/messages/${dmId}/replies`).set(auth(member.token));
    expect(ok.status).toBe(200);
  });

  test('H1: outsider cannot star someone else\'s DM', async () => {
    const res = await api().post(`/api/rooms/messages/${dmId}/star`).set(auth(outsider.token));
    expect(res.status).toBe(404);
  });

  test('H2: outsider cannot pin, react to, or mark-read someone else\'s DM', async () => {
    const Message = mongoose.model('Message');
    outsiderSock.emit('pin_message', { messageId: dmId });
    outsiderSock.emit('react_message', { messageId: dmId, emoji: '👍' });
    outsiderSock.emit('mark_messages_read', { messageIds: [dmId], recipientId: owner._id });
    await wait(400);
    const dm = await Message.findById(dmId);
    expect(dm.isPinned).toBe(false);
    expect(dm.reactions).toHaveLength(0);
    expect(dm.readBy.some((r) => String(r.user) === outsider._id)).toBe(false);

    const rest = await api().post(`/api/rooms/messages/${dmId}/react`).set(auth(outsider.token)).send({ emoji: '👍' });
    expect(rest.status).toBe(404);
  });

  test('H2: reactions must be a single real emoji', async () => {
    for (const emoji of ['x'.repeat(5000), 'abc', '👍👍', '', '<b>']) {
      const res = await api().post(`/api/rooms/messages/${dmId}/react`).set(auth(member.token)).send({ emoji });
      expect(res.status).toBe(400);
    }
    for (const emoji of ['👍', '❤️', '✌️', '🇮🇳', '👨‍👩‍👧']) {
      const res = await api().post(`/api/rooms/messages/${dmId}/react`).set(auth(member.token)).send({ emoji });
      expect(res.status).toBe(200);
    }
  });

  test('H3: the user directory does not expose email addresses', async () => {
    const res = await api().get('/api/auth/users').set(auth(outsider.token));
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    res.body.forEach((u) => expect(u.email).toBeUndefined());
  });

  test('thread replies cannot target a message in another room or DM', async () => {
    const Message = mongoose.model('Message');
    await join(outsiderSock, publicRoom._id);
    outsiderSock.emit('send_message', { roomId: publicRoom._id, content: 'cross-thread', parentMessageId: dmId });
    await wait(300);
    expect((await Message.findById(dmId)).replyCount).toBe(0);
    expect(await Message.countDocuments({ content: 'cross-thread' })).toBe(0);
  });

  test('deleted messages cannot be edited back to life', async () => {
    const Message = mongoose.model('Message');
    const mine = nextEvent(outsiderSock, 'receive_message');
    outsiderSock.emit('send_message', { roomId: publicRoom._id, content: 'oops' });
    const { _id } = await mine;
    outsiderSock.emit('delete_message', { messageId: _id });
    await wait(200);
    outsiderSock.emit('edit_message', { messageId: _id, content: 'resurrected' });
    await wait(300);
    const msg = await Message.findById(_id);
    expect(msg.isDeleted).toBe(true);
    expect(msg.content).not.toBe('resurrected');
  });

  test('server errors do not leak internals', async () => {
    const res = await api().get('/api/rooms/notanid/messages').set(auth(owner.token));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/Cast to ObjectId|mongoose|stack/i);
  });
});
