process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_12345';
process.env.NODE_ENV = 'test';

const { io: Client } = require('socket.io-client');
const request = require('supertest');
const { app, server } = require('../server');
const { connectTestDB, disconnectTestDB } = require('./dbHelper');

let baseUrl;

beforeAll(async () => {
  await connectTestDB();

  await new Promise((resolve) => {
    server.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await disconnectTestDB();
  await new Promise((resolve) => server.close(resolve));
});

describe('Socket.io Real-Time Integration Tests', () => {
  let token1;
  let user1Id;
  let token2;
  let user2Id;
  let roomId;
  let client1;
  let client2;

  beforeAll(async () => {
    const r1 = await request(app).post('/api/auth/register').send({
      username: 'sock_alice',
      email: 'sock_alice@example.com',
      password: 'password123',
    });
    token1 = r1.body.token;
    user1Id = r1.body._id;

    const r2 = await request(app).post('/api/auth/register').send({
      username: 'sock_bob',
      email: 'sock_bob@example.com',
      password: 'password123',
    });
    token2 = r2.body.token;
    user2Id = r2.body._id;

    const roomRes = await request(app)
      .post('/api/rooms')
      .set('Authorization', `Bearer ${token1}`)
      .send({ name: 'socket-test-room' });
    roomId = roomRes.body._id;

    client1 = Client(baseUrl, { auth: { token: token1 }, transports: ['websocket'] });
    client2 = Client(baseUrl, { auth: { token: token2 }, transports: ['websocket'] });

    await Promise.all([
      new Promise((resolve) => client1.on('connect', resolve)),
      new Promise((resolve) => client2.on('connect', resolve)),
    ]);
  });

  afterAll(() => {
    if (client1) client1.disconnect();
    if (client2) client2.disconnect();
  });

  test('both users join room and exchange real-time messages', async () => {
    await new Promise((resolve) => {
      let joined = 0;
      client1.once('room_users', () => {
        joined += 1;
        if (joined === 2) resolve();
      });
      client2.once('room_users', () => {
        joined += 1;
        if (joined === 2) resolve();
      });
      client1.emit('join_room', { roomId });
      client2.emit('join_room', { roomId });
    });

    const received = await new Promise((resolve) => {
      client2.once('receive_message', resolve);
      client1.emit('send_message', { roomId, content: 'Hello from socket test!' });
    });

    expect(received.content).toBe('Hello from socket test!');
    expect(received.sender.username).toBe('sock_alice');
    expect(received.room).toBe(roomId);
  });

  test('delivers 1-on-1 direct messages in real time', async () => {
    const dm = await new Promise((resolve) => {
      client2.once('receive_direct_message', resolve);
      client1.emit('send_direct_message', {
        recipientId: user2Id,
        content: 'Private DM ping',
      });
    });

    expect(dm.content).toBe('Private DM ping');
    expect(dm.sender.username).toBe('sock_alice');
  });

  test('broadcasts whiteboard strokes to other users in the room', async () => {
    const strokeData = await new Promise((resolve) => {
      client2.once('whiteboard_draw', resolve);
      client1.emit('whiteboard_draw', {
        roomId,
        stroke: { id: `${user1Id}-1-1`, tool: 'pen', color: '#ffffff', size: 3, points: [{ x: 10, y: 10 }] },
      });
    });

    expect(strokeData.stroke.id).toBe(`${user1Id}-1-1`);
    expect(strokeData.stroke.tool).toBe('pen');
    // Ownership is stamped by the server, not trusted from the client.
    expect(strokeData.stroke.userId).toBe(user1Id);
  });
});
