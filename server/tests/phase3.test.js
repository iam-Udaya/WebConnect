/**
 * Phase 3 regression suite: sessions & revocation (M5), history pagination and
 * thread filtering (B1, B2), unread activity (B5), read receipts (B6), acks (B10),
 * DM uniqueness (M10), call state (M11), room naming (M9), starred privacy,
 * body limit (L4), ICE servers (L7), test DB safety (M12).
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_12345';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const request = require('supertest');
const { io: Client } = require('socket.io-client');
const { app, server } = require('../server');
const { connectTestDB, disconnectTestDB, resolveTestUri } = require('./dbHelper');
const { migrateConversationKeys } = require('../utils/conversations');

const ORIGIN = 'http://localhost:5173';
let baseUrl;
const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const nextEvent = (socket, event, ms = 700) =>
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

/** The refresh cookie ("wc_rt=<value>") from a response, or null. */
const refreshCookieOf = (res) => {
  const header = (res.headers['set-cookie'] || []).find((c) => c.startsWith('wc_rt='));
  return header ? header.split(';')[0] : null;
};

const register = async (username, password = 'password123') => {
  const res = await api()
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({ username, email: `${username}@example.com`, password });
  expect(res.status).toBe(201);
  return { ...res.body, cookie: refreshCookieOf(res) };
};

const login = async (identifier, password = 'password123') => {
  const res = await api().post('/api/auth/login').set('Origin', ORIGIN).send({ email: identifier, password });
  return { res, body: res.body, cookie: refreshCookieOf(res) };
};

const refresh = (cookie, origin = ORIGIN) => {
  const req = api().post('/api/auth/refresh').set('Cookie', cookie);
  return origin ? req.set('Origin', origin) : req;
};

const join = async (socket, roomId) => {
  const confirmed = nextEvent(socket, 'room_users');
  socket.emit('join_room', { roomId });
  return confirmed;
};

let alice;
let bob;
let carol;

beforeAll(async () => {
  await connectTestDB();
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;
  alice = await register('p3_alice');
  bob = await register('p3_bob');
  carol = await register('p3_carol');
});

afterAll(async () => {
  sockets.forEach((s) => s.connected && s.disconnect());
  await disconnectTestDB();
  await new Promise((resolve) => server.close(resolve));
});

describe('M5: short access tokens, rotating refresh cookie, real logout', () => {
  test('login sets an httpOnly refresh cookie scoped to /api/auth and returns a short-lived access token', async () => {
    const { res, body } = await login('p3_alice');
    expect(res.status).toBe(200);
    const raw = res.headers['set-cookie'].find((c) => c.startsWith('wc_rt='));
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/Path=\/api\/auth/i);
    expect(raw).toMatch(/SameSite=Strict/i); // dev: frontend and API share localhost

    const decoded = jwt.decode(body.accessToken);
    expect(decoded.typ).toBe('access');
    expect(decoded.sid).toMatch(/^[a-f0-9]{24}$/);
    expect(decoded.exp - decoded.iat).toBeLessThanOrEqual(15 * 60);
    expect(body.token).toBe(body.accessToken);
  });

  test('refresh rotates the cookie; a replayed old secret revokes the whole session', async () => {
    const { body, cookie: c1 } = await login('p3_alice');

    const r1 = await refresh(c1);
    expect(r1.status).toBe(200);
    expect(r1.body.accessToken).toBeTruthy();
    const c2 = refreshCookieOf(r1);
    expect(c2).toBeTruthy();
    expect(c2).not.toBe(c1);

    // Same old cookie again within the grace window (two tabs at once): access token only, no rotation.
    const parallel = await refresh(c1);
    expect(parallel.status).toBe(200);
    expect(refreshCookieOf(parallel)).toBeNull();

    const r2 = await refresh(c2);
    expect(r2.status).toBe(200);
    const c3 = refreshCookieOf(r2);

    // c1 is now two rotations old: theft. The session dies, including its access tokens.
    const replay = await refresh(c1);
    expect(replay.status).toBe(401);
    expect((await refresh(c3)).status).toBe(401);
    expect((await api().get('/api/auth/me').set(auth(body.accessToken))).status).toBe(401);
    expect((await api().get('/api/auth/me').set(auth(r2.body.accessToken))).status).toBe(401);
  });

  test('refresh from a foreign origin is refused (CSRF)', async () => {
    const { cookie } = await login('p3_alice');
    expect((await refresh(cookie, 'https://evil.example')).status).toBe(403);
    expect((await refresh(cookie, 'null')).status).toBe(403);
    expect((await refresh(cookie)).status).toBe(200);
  });

  test('logout revokes the session: its access token and refresh cookie stop working immediately', async () => {
    const { body, cookie } = await login('p3_alice');
    expect((await api().get('/api/auth/me').set(auth(body.accessToken))).status).toBe(200);

    const out = await api().post('/api/auth/logout').set('Origin', ORIGIN).set('Cookie', cookie).set(auth(body.accessToken));
    expect(out.status).toBe(200);
    expect(out.headers['set-cookie'].join(';')).toMatch(/wc_rt=;/);

    expect((await api().get('/api/auth/me').set(auth(body.accessToken))).status).toBe(401);
    expect((await refresh(cookie)).status).toBe(401);
  });

  test('logout disconnects that session\'s live sockets, and only those', async () => {
    const a = await login('p3_alice');
    const b = await login('p3_alice');
    const sockA = await connect(a.body.accessToken);
    const sockB = await connect(b.body.accessToken);

    const ended = nextEvent(sockA, 'session_ended');
    const gone = nextEvent(sockA, 'disconnect');
    await api().post('/api/auth/logout').set('Origin', ORIGIN).set('Cookie', a.cookie);
    expect(await ended).toEqual({ reason: 'logged_out' });
    expect(await gone).toBeTruthy();
    await wait(100);
    expect(sockB.connected).toBe(true);

    // A revoked session cannot open new sockets either.
    await expect(connect(a.body.accessToken)).rejects.toThrow(/Authentication error/);
  });

  test('logout-all ends every session of the user', async () => {
    const u = await register('p3_multi');
    const second = await login('p3_multi');
    const sock = await connect(second.body.accessToken);
    const ended = nextEvent(sock, 'session_ended');

    expect((await api().post('/api/auth/logout-all').set('Origin', ORIGIN).set(auth(u.token))).status).toBe(200);
    expect(await ended).toEqual({ reason: 'logged_out' });
    expect((await api().get('/api/auth/me').set(auth(u.token))).status).toBe(401);
    expect((await api().get('/api/auth/me').set(auth(second.body.accessToken))).status).toBe(401);
    expect((await refresh(second.cookie)).status).toBe(401);
  });

  test('old-style long-lived tokens (no session) are rejected by REST and sockets', async () => {
    const legacy = jwt.sign({ id: alice._id }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '7d' });
    expect((await api().get('/api/auth/me').set(auth(legacy))).status).toBe(401);
    await expect(connect(legacy)).rejects.toThrow(/Authentication error/);
  });

  test('a live socket renews itself with reauth; another user\'s token is refused', async () => {
    const sock = await connect(alice.token);
    const { body } = await login('p3_alice');
    const ok = await emitAck(sock, 'reauth', { token: body.accessToken });
    expect(ok.ok).toBe(true);
    expect(ok.expiresAt).toBeGreaterThan(Date.now());

    const kicked = nextEvent(sock, 'auth_expired');
    sock.emit('reauth', { token: bob.token });
    expect(await kicked).toBeTruthy();
  });

  test('passwords are not trimmed; legacy trimmed passwords still log in', async () => {
    await register('p3_spaces', '  spaced secret  ');
    expect((await login('p3_spaces', '  spaced secret  ')).res.status).toBe(200);
    expect((await login('p3_spaces', 'spaced secret')).res.status).toBe(401);

    const User = mongoose.model('User');
    await User.updateOne({ usernameLower: 'p3_spaces' }, { $set: { password: await bcrypt.hash('legacy-trimmed', 10) } });
    expect((await login('p3_spaces', '  legacy-trimmed ')).res.status).toBe(200);
  });

  test('a username change reaches live sockets (new messages carry the new name)', async () => {
    const u = await register('p3_renamer');
    const room = (await api().post('/api/rooms').set(auth(u.token)).send({ name: 'p3-rename' })).body;
    const sock = await connect(u.token);
    await join(sock, room._id);

    expect((await api().put('/api/auth/profile').set(auth(u.token)).send({ username: 'p3_renamed' })).status).toBe(200);
    const got = nextEvent(sock, 'receive_message');
    sock.emit('send_message', { roomId: room._id, content: 'hi' });
    expect((await got).sender.username).toBe('p3_renamed');
  });
});

describe('B1/B2: history is newest-first, paginated, and excludes thread replies', () => {
  test('room history returns the newest page in display order, with a cursor for older pages', async () => {
    const room = (await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'p3-history' })).body;
    const Message = mongoose.model('Message');
    const docs = Array.from({ length: 120 }, (_, i) => ({ room: room._id, sender: alice._id, content: `m${i}` }));
    const created = await Message.insertMany(docs);
    await Message.create({ room: room._id, sender: alice._id, content: 'a thread reply', parentMessage: created[119]._id });

    const page1 = await api().get(`/api/rooms/${room._id}/messages`).set(auth(alice.token));
    expect(page1.status).toBe(200);
    expect(page1.body).toHaveLength(50);
    expect(page1.body[0].content).toBe('m70');
    expect(page1.body[49].content).toBe('m119');
    expect(page1.body.some((m) => m.content === 'a thread reply')).toBe(false);

    const page2 = await api().get(`/api/rooms/${room._id}/messages?before=${page1.body[0]._id}`).set(auth(alice.token));
    expect(page2.body.map((m) => m.content)).toEqual(Array.from({ length: 50 }, (_, i) => `m${20 + i}`));

    const page3 = await api().get(`/api/rooms/${room._id}/messages?before=${page2.body[0]._id}&limit=100`).set(auth(alice.token));
    expect(page3.body).toHaveLength(20);
    expect(page3.body[0].content).toBe('m0');

    expect((await api().get(`/api/rooms/${room._id}/messages?before=nope`).set(auth(alice.token))).status).toBe(400);
    expect((await api().get(`/api/rooms/${room._id}/messages?limit=-1`).set(auth(alice.token))).status).toBe(400);
  });

  test('DM history pages the same way and reports hasMore', async () => {
    const sockA = await connect(alice.token);
    for (let i = 0; i < 3; i++) {
      const res = await emitAck(sockA, 'send_direct_message', { recipientId: bob._id, content: `dm${i}` });
      expect(res.ok).toBe(true);
    }
    const res = await api().get(`/api/conversations/${bob._id}/messages?limit=2`).set(auth(alice.token));
    expect(res.body.messages.map((m) => m.content)).toEqual(['dm1', 'dm2']);
    expect(res.body.hasMore).toBe(true);
  });
});

describe('M10: exactly one conversation per pair', () => {
  test('concurrent first contact creates a single conversation', async () => {
    const x = await register('p3_dm_x');
    const y = await register('p3_dm_y');
    const results = await Promise.all(
      Array.from({ length: 8 }, () => api().get(`/api/conversations/${y._id}/messages`).set(auth(x.token)))
    );
    const ids = new Set(results.map((r) => r.body.conversationId));
    expect(ids.size).toBe(1);
    const Conversation = mongoose.model('Conversation');
    expect(await Conversation.countDocuments({ participants: { $all: [x._id, y._id] } })).toBe(1);
  });

  test('legacy duplicate conversations are merged by the startup migration', async () => {
    const x = await register('p3_legacy_x');
    const y = await register('p3_legacy_y');
    const Conversation = mongoose.model('Conversation');
    const Message = mongoose.model('Message');
    const ids = [new mongoose.Types.ObjectId(x._id), new mongoose.Types.ObjectId(y._id)];
    const c1 = await Conversation.collection.insertOne({ participants: ids, createdAt: new Date() });
    const c2 = await Conversation.collection.insertOne({ participants: [...ids].reverse(), createdAt: new Date() });
    await Message.create({ conversation: c1.insertedId, sender: x._id, recipient: y._id, content: 'one' });
    await Message.create({ conversation: c2.insertedId, sender: y._id, recipient: x._id, content: 'two' });

    await migrateConversationKeys();
    await migrateConversationKeys(); // idempotent

    const left = await Conversation.find({ participants: { $all: ids } });
    expect(left).toHaveLength(1);
    expect(await Message.countDocuments({ conversation: left[0]._id })).toBe(2);
    const res = await api().get(`/api/conversations/${y._id}/messages`).set(auth(x.token));
    expect(res.body.messages.map((m) => m.content).sort()).toEqual(['one', 'two']);
  });
});

describe('B5/B6/B10: unread activity, read receipts, acknowledgements', () => {
  let roomR;
  let roomS;
  let aliceSock;
  let bobSock;
  let bobInR;

  beforeAll(async () => {
    roomR = (await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'p3-activity-r' })).body;
    roomS = (await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'p3-activity-s' })).body;
    aliceSock = await connect(alice.token);
    bobSock = await connect(bob.token);
    await join(bobSock, roomR._id); // bob becomes a member of R...
    await join(bobSock, roomS._id); // ...then looks at S
    await join(aliceSock, roomR._id);
    bobInR = await connect(bob.token); // bob's second tab, which has R open
    await join(bobInR, roomR._id);
  });

  test('members looking at another room get room_activity; sockets inside the room do not', async () => {
    const activity = nextEvent(bobSock, 'room_activity');
    const tabInsideRoom = nextEvent(bobInR, 'room_activity', 400);
    const tabInsideRoomGetsMessage = nextEvent(bobInR, 'receive_message');
    const ack = await emitAck(aliceSock, 'send_message', { roomId: roomR._id, content: 'ping @p3_bob' });
    expect(ack.ok).toBe(true);
    expect(ack.messageId).toMatch(/^[a-f0-9]{24}$/);

    const evt = await activity;
    expect(evt).toMatchObject({ roomId: roomR._id, roomName: 'p3-activity-r', preview: 'ping @p3_bob', sender: { username: 'p3_alice' } });
    expect(await tabInsideRoom).toBeNull();
    expect((await tabInsideRoomGetsMessage).content).toBe('ping @p3_bob');
  });

  test('non-members and thread replies produce no activity', async () => {
    const carolSock = await connect(carol.token);
    const carolActivity = nextEvent(carolSock, 'room_activity', 400);
    const { messageId } = await emitAck(aliceSock, 'send_message', { roomId: roomR._id, content: 'top' });
    expect(await carolActivity).toBeNull();

    const bobActivity = nextEvent(bobSock, 'room_activity', 400);
    await emitAck(aliceSock, 'send_message', { roomId: roomR._id, content: 'in thread', parentMessageId: messageId });
    expect(await bobActivity).toBeNull();
  });

  test('the reader\'s own socket receives messages_read, so the client can stop re-sending', async () => {
    const { messageId } = await emitAck(bobSock, 'send_message', { roomId: roomS._id, content: 'read me' });
    await join(aliceSock, roomS._id);
    const own = nextEvent(aliceSock, 'messages_read');
    const author = nextEvent(bobSock, 'messages_read');
    aliceSock.emit('mark_messages_read', { messageIds: [messageId], roomId: roomS._id });
    expect((await own).messageIds).toEqual([messageId]);
    expect((await author).user.username).toBe('p3_alice');
  });

  test('failures come back through the ack instead of failing silently', async () => {
    const { messageId } = await emitAck(bobSock, 'send_message', { roomId: roomS._id, content: 'mine' });
    const edit = await emitAck(aliceSock, 'edit_message', { messageId, content: 'hijack' });
    expect(edit).toEqual({ ok: false, error: 'Cannot edit this message' });
    const empty = await emitAck(aliceSock, 'send_message', { roomId: roomS._id, content: '   ' });
    expect(empty.ok).toBe(false);
    const notJoined = await emitAck(aliceSock, 'send_message', { roomId: roomR._id, content: 'x' });
    expect(notJoined).toEqual({ ok: false, error: 'Join the room before sending messages' });
  });
});

describe('M11: call signaling is tied to a real call between the two users', () => {
  const OFFER = { type: 'offer', sdp: 'v=0\r\n' };
  const ANSWER = { type: 'answer', sdp: 'v=0\r\n' };
  let a;
  let b;
  let c;
  let aSock;
  let bSock;
  let cSock;

  beforeAll(async () => {
    a = await register('p3_call_a');
    b = await register('p3_call_b');
    c = await register('p3_call_c');
    aSock = await connect(a.token);
    bSock = await connect(b.token);
    cSock = await connect(c.token);
  });

  test('hang-up, reject and answer signals without a call are not relayed', async () => {
    const ended = nextEvent(bSock, 'call_ended', 400);
    const rejected = nextEvent(bSock, 'call_rejected', 400);
    const answered = nextEvent(bSock, 'call_answered', 400);
    cSock.emit('call_end', { recipientId: b._id });
    cSock.emit('call_reject', { recipientId: b._id });
    cSock.emit('call_answer', { recipientId: b._id, answer: ANSWER });
    expect(await ended).toBeNull();
    expect(await rejected).toBeNull();
    expect(await answered).toBeNull();
  });

  test('a real call relays between its two participants; a third user gets "busy" and cannot interfere', async () => {
    const incoming = nextEvent(bSock, 'incoming_call');
    aSock.emit('call_user', { recipientId: b._id, offer: OFFER, callType: 'audio' });
    expect((await incoming).from.username).toBe('p3_call_a');

    const answered = nextEvent(aSock, 'call_answered');
    bSock.emit('call_answer', { recipientId: a._id, answer: ANSWER });
    expect(await answered).toMatchObject({ from: b._id });

    const busy = nextEvent(cSock, 'call_rejected');
    const bRings = nextEvent(bSock, 'incoming_call', 400);
    cSock.emit('call_user', { recipientId: b._id, offer: OFFER });
    expect(await busy).toEqual({ from: b._id, reason: 'busy' });
    expect(await bRings).toBeNull();

    const aEnded = nextEvent(aSock, 'call_ended', 400);
    cSock.emit('call_end', { recipientId: a._id });
    expect(await aEnded).toBeNull();

    const realEnd = nextEvent(aSock, 'call_ended');
    bSock.emit('call_end', { recipientId: a._id });
    expect(await realEnd).toEqual({ from: b._id });
  });

  test('a participant disconnecting ends the call for the other side', async () => {
    const incoming = nextEvent(bSock, 'incoming_call');
    cSock.emit('call_user', { recipientId: b._id, offer: OFFER });
    expect(await incoming).toBeTruthy();
    const ended = nextEvent(bSock, 'call_ended');
    cSock.disconnect();
    expect(await ended).toEqual({ from: c._id });
  });
});

describe('M9: room naming and limits', () => {
  test('room names are unique regardless of case', async () => {
    expect((await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'P3-Case' })).status).toBe(201);
    const dup = await api().post('/api/rooms').set(auth(bob.token)).send({ name: 'p3-case' });
    expect(dup.status).toBe(400);
    expect(dup.body.message).toMatch(/already exists/);
  });

  test('invisible / bidi-override characters are rejected in names and descriptions', async () => {
    for (const name of ['p3\u200bzero', 'p3\u202Eevil', 'p3\u0007bell']) {
      expect((await api().post('/api/rooms').set(auth(alice.token)).send({ name })).status).toBe(400);
    }
    expect((await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'p3-desc', description: 'a\u202Eb' })).status).toBe(400);
    expect((await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'p3 🚀 launch' })).status).toBe(201);
  });

  test('a user can only own a bounded number of rooms', async () => {
    const u = await register('p3_hoarder');
    for (let i = 0; i < 20; i++) {
      expect((await api().post('/api/rooms').set(auth(u.token)).send({ name: `p3-hoard-${i}` })).status).toBe(201);
    }
    const over = await api().post('/api/rooms').set(auth(u.token)).send({ name: 'p3-hoard-x' });
    expect(over.status).toBe(400);
    expect(over.body.message).toMatch(/at most 20/);
  });

  test('deleting a room tells everyone to drop it from their list', async () => {
    const room = (await api().post('/api/rooms').set(auth(carol.token)).send({ name: 'p3-doomed' })).body;
    const watcher = await connect(alice.token);
    const removed = nextEvent(watcher, 'room_removed');
    expect((await api().delete(`/api/rooms/${room._id}`).set(auth(carol.token))).status).toBe(200);
    expect(await removed).toEqual({ roomId: room._id });
  });
});

describe('Starred privacy', () => {
  test('who starred a message is never exposed; each viewer sees only their own flag', async () => {
    const room = (await api().post('/api/rooms').set(auth(alice.token)).send({ name: 'p3-stars' })).body;
    const sock = await connect(alice.token);
    await join(sock, room._id);
    const { messageId } = await emitAck(sock, 'send_message', { roomId: room._id, content: 'star me' });

    const star = await api().post(`/api/rooms/messages/${messageId}/star`).set(auth(bob.token));
    expect(star.body).toEqual({ messageId, starred: true });

    const asBob = (await api().get(`/api/rooms/${room._id}/messages`).set(auth(bob.token))).body;
    const asAlice = (await api().get(`/api/rooms/${room._id}/messages`).set(auth(alice.token))).body;
    expect(asBob[0].starred).toBe(true);
    expect(asAlice[0].starred).toBe(false);
    expect(asBob[0]).not.toHaveProperty('starredBy');
    expect(asAlice[0]).not.toHaveProperty('starredBy');

    // Live socket payloads do not carry it either.
    const reacted = nextEvent(sock, 'message_reacted');
    sock.emit('react_message', { messageId, emoji: '👍' });
    expect(await reacted).not.toHaveProperty('starredBy');
  });
});

describe('L4 / L7 / M12', () => {
  test('JSON bodies over 100 KB are refused with 413', async () => {
    const res = await api()
      .put('/api/auth/profile')
      .set(auth(alice.token))
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ username: 'x'.repeat(150 * 1024) }));
    expect(res.status).toBe(413);
  });

  test('ICE servers: STUN by default; TURN credentials are minted per user and expire', async () => {
    const plain = await api().get('/api/rtc/ice-servers').set(auth(alice.token));
    expect(plain.status).toBe(200);
    expect(plain.body.iceServers[0].urls[0]).toMatch(/^stun:/);
    expect(plain.body.iceTransportPolicy).toBe('all');

    process.env.TURN_URLS = 'turn:turn.example.com:3478';
    process.env.TURN_SECRET = 'turn-shared-secret';
    process.env.RTC_RELAY_ONLY = 'true';
    try {
      const res = await api().get('/api/rtc/ice-servers').set(auth(alice.token));
      const turn = res.body.iceServers.find((s) => s.credential);
      const [expiry, userId] = turn.username.split(':');
      expect(userId).toBe(alice._id);
      expect(Number(expiry)).toBeGreaterThan(Date.now() / 1000);
      expect(res.body.iceTransportPolicy).toBe('relay');
      expect(res.headers['cache-control']).toBe('no-store');
    } finally {
      delete process.env.TURN_URLS;
      delete process.env.TURN_SECRET;
      delete process.env.RTC_RELAY_ONLY;
    }
    expect((await api().get('/api/rtc/ice-servers')).status).toBe(401);
  });

  test('the test DB helper refuses the app database and production-looking URIs', () => {
    const saved = { ...process.env };
    try {
      process.env.MONGO_URI = 'mongodb://db.internal:27017/webconnect';
      process.env.TEST_MONGO_URI = 'mongodb://db.internal:27017/webconnect';
      expect(() => resolveTestUri()).toThrow(/same as MONGO_URI/);
      process.env.TEST_MONGO_URI = 'mongodb://prod-db:27017';
      expect(() => resolveTestUri()).toThrow(/production/);
      process.env.TEST_MONGO_URI = 'mongodb+srv://cluster0.example.net';
      expect(() => resolveTestUri()).toThrow(/remote/);
      delete process.env.TEST_MONGO_URI;
      expect(resolveTestUri()).toBeNull(); // -> in-memory server
    } finally {
      process.env = saved;
    }
  });
});
