process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_12345';
process.env.NODE_ENV = 'test';

const request = require('supertest');
const { app } = require('../server');
const { connectTestDB, disconnectTestDB } = require('./dbHelper');

beforeAll(async () => {
  await connectTestDB();
});

afterAll(async () => {
  await disconnectTestDB();
});

describe('WebConnect REST API Integration Tests', () => {
  let user1Token;
  let user1Id;
  let user2Token;
  let user2Id;
  let publicRoomId;
  let privateRoomId;

  test('GET /api/health reports connected database', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('OK');
    expect(res.body.database.connected).toBe(true);
  });

  describe('/api/auth', () => {
    test('registers two users and returns JWT tokens', async () => {
      const res1 = await request(app).post('/api/auth/register').send({
        username: 'alice',
        email: 'alice@example.com',
        password: 'password123',
      });
      expect(res1.status).toBe(201);
      expect(res1.body.token).toBeDefined();
      user1Token = res1.body.token;
      user1Id = res1.body._id;

      const res2 = await request(app).post('/api/auth/register').send({
        username: 'bob',
        email: 'bob@example.com',
        password: 'password123',
      });
      expect(res2.status).toBe(201);
      user2Token = res2.body.token;
      user2Id = res2.body._id;
    });

    test('rejects duplicate email registration', async () => {
      const res = await request(app).post('/api/auth/register').send({
        username: 'alice2',
        email: 'alice@example.com',
        password: 'password123',
      });
      expect(res.status).toBe(400);
    });

    test('logs in existing user and rejects wrong password', async () => {
      const okRes = await request(app).post('/api/auth/login').send({
        email: 'alice@example.com',
        password: 'password123',
      });
      expect(okRes.status).toBe(200);
      expect(okRes.body.token).toBeDefined();

      const badRes = await request(app).post('/api/auth/login').send({
        email: 'alice@example.com',
        password: 'wrongpassword',
      });
      expect(badRes.status).toBe(401);
    });

    test('GET /api/auth/me and /api/auth/users require auth and return users', async () => {
      const unauth = await request(app).get('/api/auth/me');
      expect(unauth.status).toBe(401);

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${user1Token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.username).toBe('alice');

      const usersRes = await request(app)
        .get('/api/auth/users')
        .set('Authorization', `Bearer ${user1Token}`);
      expect(usersRes.status).toBe(200);
      expect(usersRes.body.some((u) => u.username === 'bob')).toBe(true);
    });
  });

  describe('/api/rooms', () => {
    test('creates public and private rooms', async () => {
      const pubRes = await request(app)
        .post('/api/rooms')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ name: 'general', description: 'General chat' });
      expect(pubRes.status).toBe(201);
      publicRoomId = pubRes.body._id;

      const privRes = await request(app)
        .post('/api/rooms')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({
          name: 'secret',
          description: 'Private room',
          isPrivate: true,
          password: 'pass12345',
        });
      expect(privRes.status).toBe(201);
      expect(privRes.body.isPrivate).toBe(true);
      privateRoomId = privRes.body._id;
    });

    test('verifies private room password', async () => {
      const failRes = await request(app)
        .post(`/api/rooms/${privateRoomId}/verify`)
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ password: 'wrong' });
      expect(failRes.status).toBe(401);

      const okRes = await request(app)
        .post(`/api/rooms/${privateRoomId}/verify`)
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ password: 'pass12345' });
      expect(okRes.status).toBe(200);
      expect(okRes.body.success).toBe(true);
    });

    test('lists rooms, fetches members, and updates room (creator only)', async () => {
      const listRes = await request(app)
        .get('/api/rooms')
        .set('Authorization', `Bearer ${user1Token}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.length).toBeGreaterThanOrEqual(2);

      const membersRes = await request(app)
        .get(`/api/rooms/${publicRoomId}/members`)
        .set('Authorization', `Bearer ${user1Token}`);
      expect(membersRes.status).toBe(200);
      expect(membersRes.body[0].role).toBe('Creator');

      const nonCreatorEdit = await request(app)
        .put(`/api/rooms/${publicRoomId}`)
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ description: 'Hacked' });
      expect(nonCreatorEdit.status).toBe(403);

      const creatorEdit = await request(app)
        .put(`/api/rooms/${publicRoomId}`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ description: 'Updated general chat' });
      expect(creatorEdit.status).toBe(200);
      expect(creatorEdit.body.description).toBe('Updated general chat');
    });

    test('deletes room (creator only)', async () => {
      const nonCreatorDel = await request(app)
        .delete(`/api/rooms/${privateRoomId}`)
        .set('Authorization', `Bearer ${user2Token}`);
      expect(nonCreatorDel.status).toBe(403);

      const creatorDel = await request(app)
        .delete(`/api/rooms/${privateRoomId}`)
        .set('Authorization', `Bearer ${user1Token}`);
      expect(creatorDel.status).toBe(200);
    });
  });

  describe('/api/conversations', () => {
    test('creates/fetches 1-on-1 DM conversation history', async () => {
      const res = await request(app)
        .get(`/api/conversations/${user2Id}/messages`)
        .set('Authorization', `Bearer ${user1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.conversationId).toBeDefined();
      expect(Array.isArray(res.body.messages)).toBe(true);
      expect(user1Id).toBeDefined();
    });
  });
});
