/**
 * Phase 4: access-denied matrix. One place that tries every route and socket event
 * as the wrong person (no token, forged token, outsider, non-author, non-creator)
 * and with forged fields, so a regression in any authorization rule fails here.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_12345';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { io: Client } = require('socket.io-client');
const { app, server } = require('../server');
const { connectTestDB, disconnectTestDB } = require('./dbHelper');

const ORIGIN = 'http://localhost:5173';
const FAKE_ID = new mongoose.Types.ObjectId().toString();
let baseUrl;
const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });

const nextEvent = (socket, event, ms = 600) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve(null);
    }, ms);
    function handler(data) {
      clearTimeout(timer);
      resolve(data ?? true);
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
const emitAck = (socket, event, data) => socket.timeout(2000).emitWithAck(event, data);

const register = async (username, extra = {}) => {
  const res = await api()
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({ username, email: `${username}@example.com`, password: 'password123', ...extra });
  expect(res.status).toBe(201);
  return res.body;
};

const joinAck = (socket, roomId) => emitAck(socket, 'join_room', { roomId });

let owner; // creates the private room
let member; // has the room password
let outsider; // has nothing
let ownerSock;
let memberSock;
let outsiderSock;
let room; // private
let roomMsgId; // by owner, in the private room
let dmMsgId; // owner -> member

beforeAll(async () => {
  await connectTestDB();
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;

  owner = await register('mx_owner');
  member = await register('mx_member');
  outsider = await register('mx_outsider');

  room = (await api().post('/api/rooms').set(auth(owner.token)).send({ name: 'mx-private', isPrivate: true, password: 'mx-password' })).body;
  expect((await api().post(`/api/rooms/${room._id}/verify`).set(auth(member.token)).send({ password: 'mx-password' })).status).toBe(200);

  ownerSock = await connect(owner.token);
  memberSock = await connect(member.token);
  outsiderSock = await connect(outsider.token);
  expect((await joinAck(ownerSock, room._id)).ok).toBe(true);
  expect((await joinAck(memberSock, room._id)).ok).toBe(true);

  roomMsgId = (await emitAck(ownerSock, 'send_message', { roomId: room._id, content: 'private room secret' })).messageId;
  dmMsgId = (await emitAck(ownerSock, 'send_direct_message', { recipientId: member._id, content: 'dm secret' })).messageId;
  expect(roomMsgId).toBeTruthy();
  expect(dmMsgId).toBeTruthy();
});

afterAll(async () => {
  sockets.forEach((s) => s.connected && s.disconnect());
  await disconnectTestDB();
  await new Promise((resolve) => server.close(resolve));
});

describe('Every protected REST route rejects missing and forged credentials', () => {
  const ROUTES = () => [
    ['post', '/api/auth/logout-all'],
    ['get', '/api/auth/me'],
    ['get', '/api/auth/users'],
    ['put', '/api/auth/profile'],
    ['post', '/api/auth/avatar'],
    ['get', `/api/conversations/${member._id}/messages`],
    ['get', `/api/files/${FAKE_ID}/url`],
    ['get', '/api/rooms'],
    ['post', '/api/rooms'],
    ['put', `/api/rooms/${room._id}`],
    ['delete', `/api/rooms/${room._id}`],
    ['post', `/api/rooms/${room._id}/verify`],
    ['post', `/api/rooms/${room._id}/leave`],
    ['get', `/api/rooms/${room._id}/members`],
    ['get', `/api/rooms/${room._id}/pinned`],
    ['get', `/api/rooms/${room._id}/messages/search?q=x`],
    ['get', `/api/rooms/${room._id}/messages`],
    ['get', '/api/rooms/messages/starred'],
    ['get', `/api/rooms/messages/${roomMsgId}/replies`],
    ['put', `/api/rooms/messages/${roomMsgId}`],
    ['delete', `/api/rooms/messages/${roomMsgId}`],
    ['post', `/api/rooms/messages/${roomMsgId}/react`],
    ['post', `/api/rooms/messages/${roomMsgId}/star`],
    ['post', '/api/rooms/upload'],
    ['get', '/api/rtc/ice-servers'],
  ];

  const forgedTokens = () => {
    const real = jwt.decode(owner.token);
    const claims = { id: real.id, sid: real.sid, v: real.v, typ: 'access' };
    return {
      none: null,
      garbage: 'not-a-jwt',
      wrongSecret: jwt.sign(claims, 'some-other-secret-that-is-long-enough', { algorithm: 'HS256', expiresIn: '15m' }),
      expired: jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET, { algorithm: 'HS256' }),
      algNone: `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ ...claims, exp: 9999999999 })).toString('base64url')}.`,
      refreshTypeless: jwt.sign({ id: real.id, sid: real.sid, v: real.v }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '15m' }),
      unknownSession: jwt.sign({ ...claims, sid: FAKE_ID }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '15m' }),
      staleVersion: jwt.sign({ ...claims, v: real.v + 1 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '15m' }),
    };
  };

  test.each(['none', 'garbage', 'wrongSecret', 'expired', 'algNone', 'refreshTypeless', 'unknownSession', 'staleVersion'])(
    'REST with %s token -> 401 on every route',
    async (kind) => {
      const token = forgedTokens()[kind];
      const failures = [];
      for (const [method, path] of ROUTES()) {
        let req = api()[method](path).set('Origin', ORIGIN);
        if (token) req = req.set(auth(token));
        const res = await req;
        if (res.status !== 401) failures.push(`${method.toUpperCase()} ${path} -> ${res.status}`);
      }
      expect(failures).toEqual([]);
    }
  );

  test.each(['none', 'garbage', 'wrongSecret', 'expired', 'algNone', 'refreshTypeless', 'unknownSession', 'staleVersion'])(
    'socket handshake with %s token is refused',
    async (kind) => {
      await expect(connect(forgedTokens()[kind] ?? '')).rejects.toThrow(/Authentication error/);
    }
  );

  test('refresh without a cookie, or with a forged one, is refused', async () => {
    expect((await api().post('/api/auth/refresh').set('Origin', ORIGIN)).status).toBe(401);
    for (const cookie of ['wc_rt=garbage', `wc_rt=${FAKE_ID}.${'A'.repeat(43)}`, `wc_rt=${jwt.decode(owner.token).sid}.${'B'.repeat(43)}`]) {
      expect((await api().post('/api/auth/refresh').set('Origin', ORIGIN).set('Cookie', cookie)).status).toBe(401);
    }
  });

  test('a guessed secret for a real session id is refused WITHOUT revoking that session', async () => {
    // Session ids are ObjectIds (partly predictable). The forged cookies above used the
    // owner's real session id; if guesses counted as "token reuse", anyone could log
    // other users out. (Replay of a really-issued old secret still revokes: phase3 suite.)
    expect((await api().get('/api/auth/me').set(auth(owner.token))).status).toBe(200);
  });
});

describe('Outsider vs private room (REST)', () => {
  test('cannot read, search, list, leave, or page through the room', async () => {
    const t = auth(outsider.token);
    const res = await Promise.all([
      api().get(`/api/rooms/${room._id}/messages`).set(t),
      api().get(`/api/rooms/${room._id}/messages?before=${FAKE_ID}`).set(t),
      api().get(`/api/rooms/${room._id}/messages/search?q=secret`).set(t),
      api().get(`/api/rooms/${room._id}/pinned`).set(t),
      api().get(`/api/rooms/${room._id}/members`).set(t),
      api().post(`/api/rooms/${room._id}/leave`).set(t),
    ]);
    expect(res.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 403]);
    expect(JSON.stringify(res.map((r) => r.body))).not.toMatch(/private room secret/);
  });

  test('cannot reach a room message by id: replies, react, star, edit, delete', async () => {
    const t = auth(outsider.token);
    expect((await api().get(`/api/rooms/messages/${roomMsgId}/replies`).set(t)).status).toBe(404);
    expect((await api().post(`/api/rooms/messages/${roomMsgId}/react`).set(t).send({ emoji: '👍' })).status).toBe(404);
    expect((await api().post(`/api/rooms/messages/${roomMsgId}/star`).set(t)).status).toBe(404);
    expect((await api().put(`/api/rooms/messages/${roomMsgId}`).set(t).send({ content: 'pwned' })).status).toBe(403);
    expect((await api().delete(`/api/rooms/messages/${roomMsgId}`).set(t)).status).toBe(403);

    const Message = mongoose.model('Message');
    const after = await Message.findById(roomMsgId);
    expect(after.content).toBe('private room secret');
    expect(after.isDeleted).toBe(false);
    expect(after.reactions).toHaveLength(0);
    expect(after.starredBy).toHaveLength(0);
  });

  test('cannot modify or delete the room', async () => {
    const t = auth(outsider.token);
    expect((await api().put(`/api/rooms/${room._id}`).set(t).send({ name: 'taken-over', isPrivate: false })).status).toBe(403);
    expect((await api().delete(`/api/rooms/${room._id}`).set(t)).status).toBe(403);
  });
});

describe('Member vs creator-only and author-only actions', () => {
  test('a member cannot edit, delete or change the password of the room', async () => {
    const t = auth(member.token);
    expect((await api().put(`/api/rooms/${room._id}`).set(t).send({ password: 'new-password-1', isPrivate: true })).status).toBe(403);
    expect((await api().delete(`/api/rooms/${room._id}`).set(t)).status).toBe(403);
  });

  test('a member cannot edit or delete the owner\'s messages (REST and socket)', async () => {
    const t = auth(member.token);
    expect((await api().put(`/api/rooms/messages/${roomMsgId}`).set(t).send({ content: 'edited' })).status).toBe(403);
    expect((await api().delete(`/api/rooms/messages/${roomMsgId}`).set(t)).status).toBe(403);
    expect(await emitAck(memberSock, 'delete_message', { messageId: roomMsgId })).toEqual({ ok: false, error: 'Cannot delete this message' });
    expect(await emitAck(memberSock, 'edit_message', { messageId: dmMsgId, content: 'x' })).toEqual({ ok: false, error: 'Cannot edit this message' });
    expect((await mongoose.model('Message').findById(roomMsgId)).isDeleted).toBe(false);
  });

  test('the creator cannot "leave" (and orphan) their own room', async () => {
    expect((await api().post(`/api/rooms/${room._id}/leave`).set(auth(owner.token))).status).toBe(400);
  });

  test('a lost membership also hides stars from that room', async () => {
    const t = auth(member.token);
    expect((await api().post(`/api/rooms/messages/${roomMsgId}/star`).set(t)).body.starred).toBe(true);
    expect((await api().get('/api/rooms/messages/starred').set(t)).body.map((m) => m._id)).toContain(roomMsgId);

    expect((await api().post(`/api/rooms/${room._id}/leave`).set(t)).status).toBe(200);
    const after = await api().get('/api/rooms/messages/starred').set(t);
    expect(after.body.map((m) => m._id)).not.toContain(roomMsgId);

    // Rejoin for the remaining tests.
    expect((await api().post(`/api/rooms/${room._id}/verify`).set(t).send({ password: 'mx-password' })).status).toBe(200);
    expect((await joinAck(memberSock, room._id)).ok).toBe(true);
  });
});

describe('Outsider vs private room (socket)', () => {
  test('join is refused, and nothing can be done in the room without it', async () => {
    const join = await joinAck(outsiderSock, room._id);
    expect(join.ok).toBe(false);

    const leak = nextEvent(outsiderSock, 'receive_message');
    const results = await Promise.all([
      emitAck(outsiderSock, 'send_message', { roomId: room._id, content: 'intrude' }),
      emitAck(outsiderSock, 'react_message', { messageId: roomMsgId, emoji: '👍' }),
      emitAck(outsiderSock, 'pin_message', { messageId: roomMsgId }),
      emitAck(outsiderSock, 'edit_message', { messageId: roomMsgId, content: 'x' }),
      emitAck(outsiderSock, 'delete_message', { messageId: roomMsgId }),
    ]);
    expect(results.every((r) => r.ok === false)).toBe(true);
    await emitAck(ownerSock, 'send_message', { roomId: room._id, content: 'still private' });
    expect(await leak).toBeNull();
  });

  test('marking room messages read without being in the room records nothing', async () => {
    outsiderSock.emit('mark_messages_read', { messageIds: [roomMsgId], roomId: room._id });
    outsiderSock.emit('mark_messages_read', { messageIds: [dmMsgId], recipientId: owner._id });
    await new Promise((r) => setTimeout(r, 300));
    const Message = mongoose.model('Message');
    const ids = [(await Message.findById(roomMsgId)).readBy, (await Message.findById(dmMsgId)).readBy].flat().map((r) => String(r.user));
    expect(ids).not.toContain(outsider._id);
  });

  test('outsiders get no whiteboard state, strokes or clears', async () => {
    const state = nextEvent(outsiderSock, 'whiteboard_state_sync');
    outsiderSock.emit('whiteboard_state_request', { roomId: room._id });
    expect(await state).toBeNull();
    const draw = nextEvent(memberSock, 'whiteboard_draw');
    outsiderSock.emit('whiteboard_draw', { roomId: room._id, stroke: { id: `${outsider._id}-1`, tool: 'pen', points: [{ x: 1, y: 1 }] } });
    expect(await draw).toBeNull();
  });

  test('evicted sockets lose the room immediately (password change)', async () => {
    const revoked = nextEvent(memberSock, 'room_access_revoked');
    expect((await api().put(`/api/rooms/${room._id}`).set(auth(owner.token)).send({ isPrivate: true, password: 'mx-password-2' })).status).toBe(200);
    expect(await revoked).toEqual({ roomId: room._id, reason: 'password_changed' });
    expect((await emitAck(memberSock, 'send_message', { roomId: room._id, content: 'after eviction' })).ok).toBe(false);
    expect((await joinAck(memberSock, room._id)).ok).toBe(false);
  });
});

describe('DMs and calls cannot target yourself, ghosts, or bad ids', () => {
  test('REST conversations', async () => {
    const t = auth(owner.token);
    expect((await api().get(`/api/conversations/${owner._id}/messages`).set(t)).status).toBe(400);
    expect((await api().get(`/api/conversations/${FAKE_ID}/messages`).set(t)).status).toBe(404);
    expect((await api().get('/api/conversations/not-an-id/messages').set(t)).status).toBe(400);
    expect(await mongoose.model('Conversation').countDocuments({ participants: FAKE_ID })).toBe(0);
  });

  test('socket DMs', async () => {
    for (const recipientId of [owner._id, FAKE_ID, 'nope', { $ne: null }]) {
      expect(await emitAck(ownerSock, 'send_direct_message', { recipientId, content: 'hi' })).toEqual({ ok: false, error: 'Invalid recipient' });
    }
  });

  test('outsiders cannot read a DM by any route', async () => {
    const t = auth(outsider.token);
    expect((await api().get(`/api/rooms/messages/${dmMsgId}/replies`).set(t)).status).toBe(404);
    expect((await api().post(`/api/rooms/messages/${dmMsgId}/react`).set(t).send({ emoji: '👍' })).status).toBe(404);
    const thread = await emitAck(outsiderSock, 'send_direct_message', { recipientId: member._id, content: 'x', parentMessageId: dmMsgId });
    expect(thread).toEqual({ ok: false, error: 'Invalid thread' });
  });

  test('calls to yourself or to non-users are refused', async () => {
    const offer = { type: 'offer', sdp: 'v=0\r\n' };
    for (const recipientId of [owner._id, FAKE_ID]) {
      expect((await emitAck(ownerSock, 'call_user', { recipientId, offer })).ok).toBe(false);
    }
  });
});

describe('Mass assignment: forged fields are ignored', () => {
  test('register ignores _id, tokenVersion and avatar from the client', async () => {
    const forgedId = new mongoose.Types.ObjectId().toString();
    const u = await register('mx_forger', { _id: forgedId, tokenVersion: 99, avatar: 'https://evil.example/p.gif' });
    expect(u._id).not.toBe(forgedId);
    expect(u.avatar).toBe('');
    const stored = await mongoose.model('User').findById(u._id);
    expect(stored.tokenVersion).toBe(0);
  });

  test('profile update cannot change email, password, or tokenVersion', async () => {
    const u = await register('mx_profile');
    await api().put('/api/auth/profile').set(auth(u.token)).send({ email: 'stolen@example.com', password: 'x', tokenVersion: 7 });
    const stored = await mongoose.model('User').findById(u._id);
    expect(stored.email).toBe('mx_profile@example.com');
    expect(stored.tokenVersion).toBe(0);
    // The original password still works.
    expect((await api().post('/api/auth/login').set('Origin', ORIGIN).send({ email: 'mx_profile', password: 'password123' })).status).toBe(200);
  });

  test('room creation ignores createdBy and members from the client', async () => {
    const res = await api()
      .post('/api/rooms')
      .set(auth(outsider.token))
      .send({ name: 'mx-forged', createdBy: owner._id, members: [owner._id, member._id] });
    expect(res.status).toBe(201);
    const stored = await mongoose.model('Room').findById(res.body._id);
    expect(String(stored.createdBy)).toBe(outsider._id);
    expect(stored.members.map(String)).toEqual([outsider._id]);
  });

  test('socket messages ignore forged sender, isPinned, readBy and replyCount', async () => {
    const r = (await api().post('/api/rooms').set(auth(outsider.token)).send({ name: 'mx-forged-msg' })).body;
    expect((await joinAck(outsiderSock, r._id)).ok).toBe(true);
    const { messageId } = await emitAck(outsiderSock, 'send_message', {
      roomId: r._id,
      content: 'me',
      sender: owner._id,
      isPinned: true,
      replyCount: 500,
      readBy: [{ user: owner._id }],
      starredBy: [owner._id],
    });
    const stored = await mongoose.model('Message').findById(messageId);
    expect(String(stored.sender)).toBe(outsider._id);
    expect(stored.isPinned).toBe(false);
    expect(stored.replyCount).toBe(0);
    expect(stored.readBy).toHaveLength(0);
    expect(stored.starredBy).toHaveLength(0);
  });
});

describe('Operator injection through query strings and bodies', () => {
  test('query operators in pagination and search are rejected or neutralized', async () => {
    const t = auth(owner.token);
    expect((await api().get(`/api/rooms/${room._id}/messages?before[$gt]=0`).set(t)).status).toBe(400);
    expect((await api().get(`/api/rooms/${room._id}/messages?limit[$gt]=0`).set(t)).status).toBe(400);
    const search = await api().get(`/api/rooms/${room._id}/messages/search?q[$regex]=.*`).set(t);
    expect(search.status).toBe(400);
  });

  test('a password object cannot match a room password', async () => {
    const res = await api().post(`/api/rooms/${room._id}/verify`).set(auth(outsider.token)).send({ password: { $ne: 'x' } });
    expect([400, 401]).toContain(res.status);
    expect((await api().get(`/api/rooms/${room._id}/messages`).set(auth(outsider.token))).status).toBe(403);
  });
});
