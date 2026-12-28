const User = require('../models/User');
const Message = require('../models/Message');
const Room = require('../models/Room');
const Conversation = require('../models/Conversation');
const { authenticateAccessToken } = require('../utils/tokens');
const { getOrCreateConversation } = require('../utils/conversations');
const { loadRoomForUser, canAccessMessage } = require('../utils/access');
const { isId, idOf, sameId, isValidEmoji } = require('../utils/validate');
const mongoose = require('mongoose');
const Upload = require('../models/Upload');
const { toggleReaction } = require('../utils/reactions');
const { softDeleteMessage } = require('../utils/messages');
const { signFileUrl } = require('../utils/files');
const { SocketRateLimiter } = require('./rateLimiter');
const { sanitizeStroke, strokeCost, sanitizeDescription, sanitizeCandidate } = require('./sanitize');

// Track online users per room: { roomId: Array of { userId, username, avatar, socketId } }
const roomUsers = {};

// Track whiteboard strokes per room: { roomId: Array of stroke objects }
const roomWhiteboardStates = {};

const MAX_READ_BATCH = 200;

// Whiteboard memory bounds (per room).
const MAX_STROKES_PER_ROOM = 5000;
const MAX_POINTS_PER_ROOM = 300000;
const roomWhiteboardCost = {}; // roomId -> total points stored

// Connection bounds.
const MAX_SOCKETS_PER_USER = 10;
const socketsPerUser = new Map(); // userId -> count

const rateLimiter = new SocketRateLimiter();

// A socket whose access token expired gets this long to send `reauth` with a fresh one.
const AUTH_GRACE_MS = 60 * 1000;
const AUTH_SWEEP_MS = 30 * 1000;

const sessionRoom = (sid) => `session:${sid}`;

// Thread replies and messages addressed to the reader carry previews this long in room_activity.
const ACTIVITY_PREVIEW_CHARS = 140;

/**
 * 1-on-1 call state: userId -> { peer, role: 'caller' | 'callee', since, answered }.
 * Signaling is relayed only between the two users of an existing call.
 */
const calls = new Map();
const CALL_RING_MS = 60 * 1000;

function activeCall(userId) {
  const c = calls.get(userId);
  if (!c) return null;
  if (!c.answered && Date.now() - c.since > CALL_RING_MS) {
    endCall(userId); // unanswered ring timed out
    return null;
  }
  return c;
}

/** Clears the call of `userId` (and its peer's side). Returns the peer id, if any. */
function endCall(userId) {
  const c = calls.get(userId);
  if (!c) return null;
  calls.delete(userId);
  if (calls.get(c.peer)?.peer === userId) calls.delete(c.peer);
  return c.peer;
}

/**
 * Small TTL cache so per-keystroke events (typing_dm) and call signaling can
 * check that the target is a real user without a DB round-trip every time.
 */
const knownUsers = new Map(); // userId -> expiresAt
const KNOWN_USER_TTL_MS = 10 * 60 * 1000;
async function isRealUser(id) {
  const key = String(id);
  const exp = knownUsers.get(key);
  if (exp && exp > Date.now()) return true;
  const exists = await User.exists({ _id: key });
  if (exists) {
    if (knownUsers.size > 10000) knownUsers.clear();
    knownUsers.set(key, Date.now() + KNOWN_USER_TTL_MS);
  }
  return Boolean(exists);
}

const POPULATE_FULL = [
  { path: 'sender', select: 'username avatar' },
  { path: 'readBy.user', select: 'username avatar' },
  { path: 'reactions.users', select: 'username avatar' },
];

/**
 * True only if this socket joined `roomId` through the authorized `join_room` path.
 * (socket.rooms also contains the user's personal DM channel, so it is not enough on its own.)
 */
const inRoom = (socket, roomId) =>
  isId(roomId) && socket.data.currentRoom === String(roomId) && socket.rooms.has(String(roomId));

/** Emits a message-level event to whoever may see that message. */
function emitToMessageAudience(io, message, event, payload) {
  if (message.room) {
    io.to(idOf(message.room)).emit(event, payload);
  } else if (message.recipient) {
    io.to(idOf(message.sender)).to(idOf(message.recipient)).emit(event, payload);
  }
}

function removeFromRoom(socket, io) {
  const roomId = socket.data.currentRoom;
  if (!roomId) return;

  socket.leave(roomId);
  if (roomUsers[roomId]) {
    roomUsers[roomId] = roomUsers[roomId].filter((u) => u.socketId !== socket.id);
    io.to(roomId).emit('room_users', roomUsers[roomId]);

    if (roomUsers[roomId].length === 0) {
      delete roomUsers[roomId];
      delete roomWhiteboardStates[roomId];
      delete roomWhiteboardCost[roomId];
    }
  }
  socket.data.currentRoom = null;
}

/**
 * Removes connected sockets from a room after access changes (left, password changed, deleted).
 * Single-instance implementation; with the Redis adapter this becomes io.in(room).fetchSockets().
 */
function evictFromRoom(io, roomId, { reason, shouldEvict }) {
  if (!io) return;
  const nsp = io.of('/');
  const socketIds = nsp.adapter.rooms.get(String(roomId));
  if (!socketIds) {
    if (reason === 'deleted') {
      delete roomWhiteboardStates[roomId];
      delete roomWhiteboardCost[roomId];
    }
    return;
  }
  for (const socketId of [...socketIds]) {
    const s = nsp.sockets.get(socketId);
    if (!s || !shouldEvict(s.data.user._id)) continue;
    removeFromRoom(s, io);
    s.emit('room_access_revoked', { roomId: String(roomId), reason });
  }
  if (reason === 'deleted') {
    delete roomWhiteboardStates[roomId];
    delete roomWhiteboardCost[roomId];
  }
}

/** Ends every live connection of one login session (logout, token theft). */
function disconnectSession(io, sessionId, reason) {
  if (!io || !sessionId) return;
  io.to(sessionRoom(sessionId)).emit('session_ended', { reason });
  io.in(sessionRoom(sessionId)).disconnectSockets(true);
}

/** Ends every live connection of a user (logout on all devices). */
function disconnectUser(io, userId, reason) {
  if (!io || !userId) return;
  io.to(String(userId)).emit('session_ended', { reason });
  io.in(String(userId)).disconnectSockets(true);
}

/** Pushes a profile change (username/avatar) into the user's live socket snapshots. */
function refreshSocketUser(io, user) {
  if (!io || !user) return;
  const nsp = io.of('/');
  const socketIds = nsp.adapter.rooms.get(String(user._id));
  if (!socketIds) return;
  const touchedRooms = new Set();
  for (const socketId of socketIds) {
    const s = nsp.sockets.get(socketId);
    if (!s) continue;
    s.data.user.username = user.username;
    s.data.user.avatar = user.avatar || '';
    const roomId = s.data.currentRoom;
    const entry = roomId && roomUsers[roomId]?.find((u) => u.socketId === s.id);
    if (entry) {
      entry.username = user.username;
      entry.avatar = user.avatar || '';
      touchedRooms.add(roomId);
    }
  }
  for (const roomId of touchedRooms) io.to(roomId).emit('room_users', roomUsers[roomId]);
}

let authSweepTimer = null;
/** Disconnects sockets whose access token expired and was not renewed via `reauth`. */
function startAuthSweep(io) {
  if (authSweepTimer) return;
  authSweepTimer = setInterval(() => {
    const now = Date.now();
    for (const s of io.of('/').sockets.values()) {
      if (s.data.tokenExp && now > s.data.tokenExp + AUTH_GRACE_MS) {
        s.emit('auth_expired');
        s.disconnect(true);
      }
    }
  }, AUTH_SWEEP_MS);
  authSweepTimer.unref();
}

const socketHandler = (io) => {
  startAuthSweep(io);

  // Authenticate socket connection in middleware BEFORE 'connection' fires,
  // so event listeners (join_room, send_message, etc.) are registered synchronously
  // and never miss events emitted right on connect.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string' || !token) {
      return next(new Error('Authentication error: No token provided'));
    }

    try {
      const auth = await authenticateAccessToken(token);
      if (!auth) {
        return next(new Error('Authentication error: Invalid token'));
      }
      const uid = String(auth.user._id);
      if ((socketsPerUser.get(uid) || 0) >= MAX_SOCKETS_PER_USER) {
        return next(new Error('Too many open connections'));
      }
      socket.data.user = auth.user;
      socket.data.sid = String(auth.session._id);
      socket.data.tokenExp = auth.decoded.exp * 1000;
      socket.data.currentRoom = null;
      next();
    } catch {
      return next(new Error('Authentication error: Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const currentUser = socket.data.user;
    const myId = currentUser._id.toString();

    socketsPerUser.set(myId, (socketsPerUser.get(myId) || 0) + 1);

    // Personal channel (DMs, notifications) and login-session channel (logout).
    socket.join(myId);
    socket.join(sessionRoom(socket.data.sid));

    /**
     * Registers a hardened handler: a missing/non-object payload becomes {},
     * and every error (sync or async) is caught, so one malformed event
     * can never crash the process for everyone.
     */
    let lastLimitNotice = 0;
    const DENIED = Symbol('denied');
    /** Handlers `return deny(msg)`; the wrapper routes it to the ack or an `error` event. */
    const deny = (message) => ({ [DENIED]: message });

    const on = (event, category, handler) => {
      socket.on(event, async (payload, ackArg) => {
        // Supports emit(event, data, ack) and emit(event, ack).
        let ack = typeof ackArg === 'function' ? ackArg : null;
        if (typeof payload === 'function') {
          ack = payload;
          payload = undefined;
        }
        const fail = (message, extra) => {
          if (ack) ack({ ok: false, error: message, ...extra });
          else socket.emit('error', { message });
        };

        if (event !== 'reauth' && socket.data.tokenExp && Date.now() > socket.data.tokenExp + AUTH_GRACE_MS) {
          socket.emit('auth_expired');
          socket.disconnect(true);
          return;
        }

        const verdict = rateLimiter.consume(myId, category);
        if (!verdict.allowed) {
          if (verdict.abusive) {
            console.warn(`[socket] disconnecting ${currentUser.username}: event flood`);
            socket.emit('error', { message: 'Too many requests. You have been disconnected.' });
            socket.disconnect(true);
          } else if (ack) {
            ack({ ok: false, error: 'You are doing that too fast. Please slow down.', retryAfterMs: verdict.retryAfterMs });
          } else if (!verdict.silent && Date.now() - lastLimitNotice > 2000) {
            lastLimitNotice = Date.now();
            socket.emit('rate_limited', { event, retryAfterMs: verdict.retryAfterMs });
          }
          return;
        }
        const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
        try {
          const result = await handler(data);
          if (result && result[DENIED]) return fail(result[DENIED]);
          if (ack) ack({ ok: true, ...(result && typeof result === 'object' && !Array.isArray(result) ? result : {}) });
        } catch (err) {
          console.error(`[socket:${event}] ${currentUser.username}: ${err.message}`);
          fail('Request failed');
        }
      });
    };

    // --- Re-authenticate a live socket with a fresh access token (no reconnect needed) ---
    on('reauth', 'misc', async ({ token }) => {
      const auth = await authenticateAccessToken(token);
      if (!auth || String(auth.user._id) !== myId) {
        socket.emit('auth_expired');
        socket.disconnect(true);
        return undefined;
      }
      const sid = String(auth.session._id);
      if (sid !== socket.data.sid) {
        socket.leave(sessionRoom(socket.data.sid));
        socket.data.sid = sid;
        socket.join(sessionRoom(sid));
      }
      socket.data.tokenExp = auth.decoded.exp * 1000;
      currentUser.username = auth.user.username;
      currentUser.avatar = auth.user.avatar || '';
      return { expiresAt: socket.data.tokenExp };
    });

    // --- Join Room ---
    on('join_room', 'join', async ({ roomId }) => {
      const { room, status } = await loadRoomForUser(roomId, currentUser._id);
      if (status === 400 || status === 404) return deny('Room not found');
      if (status === 403) {
        socket.emit('room_access_denied', { roomId: String(roomId) });
        return deny('This room is private. Enter the room password to join.');
      }

      const id = String(room._id);
      if (socket.data.currentRoom && socket.data.currentRoom !== id) {
        removeFromRoom(socket, io);
      }

      // Record public-room membership (private rooms gain members only via /verify).
      if (!room.isPrivate) {
        await Room.updateOne({ _id: room._id }, { $addToSet: { members: currentUser._id } });
      }

      socket.join(id);
      socket.data.currentRoom = id;

      if (!roomUsers[id]) roomUsers[id] = [];
      roomUsers[id] = roomUsers[id].filter((u) => u.socketId !== socket.id);
      roomUsers[id].push({
        userId: myId,
        username: currentUser.username,
        avatar: currentUser.avatar || '',
        socketId: socket.id,
      });

      io.to(id).emit('room_users', roomUsers[id]);
      return { roomId: id };
    });

    // --- Typing Indicators (Rooms) ---
    on('typing', 'typing', ({ roomId }) => {
      if (!inRoom(socket, roomId)) return;
      socket.to(String(roomId)).emit('user_typing', {
        userId: myId,
        username: currentUser.username,
        roomId: String(roomId),
      });
    });

    on('stop_typing', 'typing', ({ roomId }) => {
      if (!inRoom(socket, roomId)) return;
      socket.to(String(roomId)).emit('user_stop_typing', {
        userId: myId,
        username: currentUser.username,
        roomId: String(roomId),
      });
    });

    // --- Typing Indicators (Direct Messages) ---
    on('typing_dm', 'typing', async ({ recipientId }) => {
      if (!isId(recipientId) || sameId(recipientId, myId) || !(await isRealUser(recipientId))) return;
      io.to(String(recipientId)).emit('user_typing_dm', {
        senderId: myId,
        username: currentUser.username,
      });
    });

    on('stop_typing_dm', 'typing', async ({ recipientId }) => {
      if (!isId(recipientId) || sameId(recipientId, myId) || !(await isRealUser(recipientId))) return;
      io.to(String(recipientId)).emit('user_stop_typing_dm', { senderId: myId });
    });

    /**
     * Reads text + attachment. Attachments are referenced ONLY by uploadId; any
     * client-supplied fileUrl/fileName/fileType is ignored. The upload must belong
     * to the sender and not be attached to another message; it is claimed atomically.
     * @returns {{ ok: boolean, fields?: object, upload?: object, messageId?: ObjectId, error?: string }}
     */
    const readMessageFields = async ({ content, uploadId }) => {
      const text = typeof content === 'string' ? content.trim() : '';
      const wantsFile = uploadId !== undefined && uploadId !== null && uploadId !== '';
      if (!text && !wantsFile) return { ok: false };
      if (text.length > 1000) return { ok: false, error: 'Message cannot exceed 1000 characters' };

      const messageId = new mongoose.Types.ObjectId();
      if (!wantsFile) {
        return { ok: true, messageId, fields: { content: text, fileUrl: '', fileName: '', fileType: '' } };
      }
      if (!isId(uploadId)) return { ok: false, error: 'Attachment not found' };

      const upload = await Upload.findOneAndUpdate(
        { _id: uploadId, owner: currentUser._id, kind: 'attachment', message: null, deletedAt: null },
        { $set: { message: messageId } },
        { returnDocument: 'after' }
      );
      if (!upload) return { ok: false, error: 'Attachment not found' };

      return {
        ok: true,
        messageId,
        upload,
        fields: { content: text, upload: upload._id, fileUrl: '', fileName: upload.originalName, fileType: upload.mimeType },
      };
    };

    /** Releases a claimed upload when the message could not be created. */
    const releaseUpload = async (read) => {
      if (read?.upload) await Upload.updateOne({ _id: read.upload._id, message: read.messageId }, { $set: { message: null } });
    };

    /** Public shape of the attachment part of a live message payload. */
    const attachmentOut = (fields) =>
      fields.upload
        ? { upload: String(fields.upload), fileUrl: signFileUrl(fields.upload), fileName: fields.fileName, fileType: fields.fileType }
        : { upload: null, fileUrl: '', fileName: '', fileType: '' };

    /**
     * A thread parent must live in the same room / conversation, be a top-level
     * message, and not be deleted.
     */
    const loadThreadParent = async (parentMessageId, scope) => {
      if (parentMessageId === undefined || parentMessageId === null || parentMessageId === '') return { ok: true, parent: null };
      if (!isId(parentMessageId)) return { ok: false };
      const parent = await Message.findById(parentMessageId).select('room conversation parentMessage isDeleted');
      if (!parent || parent.isDeleted || parent.parentMessage) return { ok: false };
      if (scope.roomId && !sameId(parent.room, scope.roomId)) return { ok: false };
      if (scope.conversationId && !sameId(parent.conversation, scope.conversationId)) return { ok: false };
      return { ok: true, parent };
    };

    /**
     * Unread badges / notifications for members who are NOT looking at the room
     * (each socket is only joined to the room it has open). Sent to members' personal
     * channels, excluding every socket currently inside the room.
     */
    const notifyRoomActivity = async (roomId, msg) => {
      const room = await Room.findById(roomId).select('members name').lean();
      const targets = (room?.members || []).map(String).filter((id) => id !== myId);
      if (!targets.length) return;
      io.to(targets)
        .except(String(roomId))
        .emit('room_activity', {
          roomId: String(roomId),
          roomName: room.name,
          messageId: String(msg._id),
          sender: { _id: myId, username: currentUser.username },
          preview: (msg.content || '').slice(0, ACTIVITY_PREVIEW_CHARS),
          hasAttachment: Boolean(msg.upload),
          createdAt: msg.createdAt,
        });
    };

    // --- Send Room Message ---
    on('send_message', 'message', async (payload) => {
      const { roomId, parentMessageId } = payload;
      if (!inRoom(socket, roomId)) return deny('Join the room before sending messages');

      const thread = await loadThreadParent(parentMessageId, { roomId });
      if (!thread.ok) return deny('Invalid thread');

      const read = await readMessageFields(payload);
      if (!read.ok) return deny(read.error || 'Message is empty');
      const { fields } = read;

      let message;
      try {
        message = await Message.create({
          _id: read.messageId,
          room: roomId,
          sender: currentUser._id,
          ...fields,
          parentMessage: thread.parent ? thread.parent._id : null,
        });
      } catch (err) {
        await releaseUpload(read);
        throw err;
      }

      if (thread.parent) {
        await Message.updateOne({ _id: thread.parent._id }, { $inc: { replyCount: 1 } });
      }

      const payloadOut = {
        _id: message._id,
        content: fields.content,
        ...attachmentOut(fields),
        sender: { _id: currentUser._id, username: currentUser.username, avatar: currentUser.avatar },
        room: String(roomId),
        parentMessage: thread.parent ? String(thread.parent._id) : null,
        replyCount: 0,
        isEdited: false,
        isDeleted: false,
        reactions: [],
        readBy: [],
        createdAt: message.createdAt,
      };

      io.to(String(roomId)).emit('receive_message', payloadOut);
      if (thread.parent) {
        io.to(String(roomId)).emit('message_reply_added', {
          parentMessageId: String(thread.parent._id),
          reply: payloadOut,
        });
      } else {
        await notifyRoomActivity(roomId, payloadOut);
      }
      return { messageId: String(message._id) };
    });

    // --- Send Direct Message ---
    on('send_direct_message', 'message', async (payload) => {
      const { recipientId, parentMessageId } = payload;
      if (!isId(recipientId) || sameId(recipientId, myId)) return deny('Invalid recipient');

      if (!(await isRealUser(recipientId))) return deny('Invalid recipient');

      const conversation = await getOrCreateConversation(currentUser._id, recipientId);

      const thread = await loadThreadParent(parentMessageId, { conversationId: conversation._id });
      if (!thread.ok) return deny('Invalid thread');

      const read = await readMessageFields(payload);
      if (!read.ok) return deny(read.error || 'Message is empty');
      const { fields } = read;

      let message;
      try {
        message = await Message.create({
          _id: read.messageId,
          conversation: conversation._id,
          recipient: recipientId,
          sender: currentUser._id,
          ...fields,
          parentMessage: thread.parent ? thread.parent._id : null,
        });
      } catch (err) {
        await releaseUpload(read);
        throw err;
      }

      if (thread.parent) {
        await Message.updateOne({ _id: thread.parent._id }, { $inc: { replyCount: 1 } });
      }

      await Conversation.updateOne({ _id: conversation._id }, { $set: { lastMessage: message._id } });

      const payloadOut = {
        _id: message._id,
        content: fields.content,
        ...attachmentOut(fields),
        sender: { _id: currentUser._id, username: currentUser.username, avatar: currentUser.avatar },
        // `recipient` matches the stored/history shape; `recipientId` kept for older clients.
        recipient: String(recipientId),
        recipientId: String(recipientId),
        conversationId: conversation._id,
        parentMessage: thread.parent ? String(thread.parent._id) : null,
        replyCount: 0,
        isEdited: false,
        isDeleted: false,
        reactions: [],
        readBy: [],
        createdAt: message.createdAt,
      };

      io.to(myId).to(String(recipientId)).emit('receive_direct_message', payloadOut);
      if (thread.parent) {
        io.to(myId).to(String(recipientId)).emit('message_reply_added', {
          parentMessageId: String(thread.parent._id),
          reply: payloadOut,
        });
      }
      return { messageId: String(message._id) };
    });

    // --- Edit Message (author only) ---
    on('edit_message', 'mutate', async ({ messageId, content }) => {
      if (!isId(messageId) || typeof content !== 'string' || !content.trim()) return deny('Message cannot be empty');
      if (content.trim().length > 1000) return deny('Message cannot exceed 1000 characters');
      const message = await Message.findById(messageId);
      if (!message || !sameId(message.sender, myId) || message.isDeleted) return deny('Cannot edit this message');

      message.content = content.trim();
      message.isEdited = true;
      await message.save();
      await message.populate(POPULATE_FULL);

      emitToMessageAudience(io, message, 'message_updated', message);
      return undefined;
    });

    // --- Delete Message (author only) ---
    on('delete_message', 'mutate', async ({ messageId }) => {
      if (!isId(messageId)) return deny('Cannot delete this message');
      const message = await Message.findById(messageId);
      if (!message || !sameId(message.sender, myId)) return deny('Cannot delete this message');

      await softDeleteMessage(message);
      await message.populate(POPULATE_FULL);

      emitToMessageAudience(io, message, 'message_deleted', message);
    });

    // --- React to Message (anyone who can see it) ---
    on('react_message', 'mutate', async ({ messageId, emoji }) => {
      if (!isId(messageId) || !isValidEmoji(emoji)) return deny('Invalid reaction');
      const message = await Message.findById(messageId);
      if (!message || !(await canAccessMessage(message, currentUser._id))) return deny('Message not found');

      const err = toggleReaction(message, currentUser._id, emoji);
      if (err) return deny(err);

      await message.save();
      await message.populate(POPULATE_FULL);

      emitToMessageAudience(io, message, 'message_reacted', message);
    });

    // --- Pin / Unpin Message (anyone who can see it) ---
    on('pin_message', 'mutate', async ({ messageId }) => {
      if (!isId(messageId)) return deny('Message not found');
      const message = await Message.findById(messageId);
      if (!message || message.isDeleted || !(await canAccessMessage(message, currentUser._id))) {
        return deny('Message not found');
      }

      message.isPinned = !message.isPinned;
      message.pinnedBy = message.isPinned ? currentUser._id : null;
      message.pinnedAt = message.isPinned ? new Date() : null;

      await message.save();
      await message.populate([...POPULATE_FULL, { path: 'pinnedBy', select: 'username' }]);

      emitToMessageAudience(io, message, 'message_pinned', message);
    });

    // --- Read Receipts (only for messages actually addressed to / visible to this user) ---
    on('mark_messages_read', 'read', async ({ messageIds, roomId, recipientId }) => {
      if (!Array.isArray(messageIds)) return;
      const ids = [...new Set(messageIds.filter(isId).map(String))].slice(0, MAX_READ_BATCH);
      if (!ids.length) return;

      let scope;
      let target;
      if (roomId !== undefined) {
        if (!inRoom(socket, roomId)) return;
        scope = { room: roomId };
        target = { roomId: String(roomId) };
      } else if (isId(recipientId)) {
        // DM: only messages the other person sent to me.
        scope = { sender: recipientId, recipient: currentUser._id };
        target = { recipientId: String(recipientId) };
      } else {
        return;
      }

      const filter = {
        _id: { $in: ids },
        ...scope,
        sender: scope.sender || { $ne: currentUser._id },
        'readBy.user': { $ne: currentUser._id },
      };
      const eligible = await Message.find(filter).select('_id');
      if (!eligible.length) return;

      const eligibleIds = eligible.map((m) => m._id);
      const readAt = new Date();
      await Message.updateMany(
        { _id: { $in: eligibleIds }, 'readBy.user': { $ne: currentUser._id } },
        { $push: { readBy: { user: currentUser._id, readAt } } }
      );

      const readPayload = {
        messageIds: eligibleIds.map(String),
        user: { _id: myId, username: currentUser.username, avatar: currentUser.avatar || '' },
        readAt,
      };

      // The reader's own sockets get it too, so their state records the read and
      // they stop re-sending receipts for the same messages.
      if (target.roomId) {
        io.to(target.roomId).to(myId).emit('messages_read', readPayload);
      } else {
        io.to(target.recipientId).to(myId).emit('messages_read', readPayload);
      }
    });

    // --- Whiteboard (members of the joined room only) ---
    /**
     * Validates, owns and stores a stroke. Rejects ids that are not the sender's
     * (prefix `${userId}-`) or already exist, and enforces per-room bounds.
     */
    const addStroke = (roomId, rawStroke) => {
      const id = String(roomId);
      const stroke = sanitizeStroke(rawStroke, myId);
      if (!stroke || !stroke.id.startsWith(`${myId}-`)) return { error: 'Invalid stroke' };
      const strokes = roomWhiteboardStates[id] || (roomWhiteboardStates[id] = []);
      if (strokes.some((s) => s.id === stroke.id)) return { stroke: null }; // duplicate: ignore
      const cost = strokeCost(stroke);
      if (strokes.length >= MAX_STROKES_PER_ROOM || (roomWhiteboardCost[id] || 0) + cost > MAX_POINTS_PER_ROOM) {
        return { error: 'The whiteboard is full. Ask the room creator to clear it.' };
      }
      strokes.push(stroke);
      roomWhiteboardCost[id] = (roomWhiteboardCost[id] || 0) + cost;
      return { stroke };
    };

    on('whiteboard_draw', 'draw', ({ roomId, stroke }) => {
      if (!inRoom(socket, roomId)) return undefined;
      const added = addStroke(roomId, stroke);
      if (added.error) return deny(added.error);
      if (added.stroke) socket.to(String(roomId)).emit('whiteboard_draw', { stroke: added.stroke });
      return undefined;
    });

    on('whiteboard_cursor', 'cursor', ({ roomId, cursor }) => {
      if (!inRoom(socket, roomId) || !cursor || typeof cursor !== 'object') return;
      socket.to(String(roomId)).emit('whiteboard_cursor', {
        cursor: { x: Number(cursor.x) || 0, y: Number(cursor.y) || 0, ts: Date.now(), userId: myId, username: currentUser.username },
      });
    });

    // Only the room creator may wipe the shared board.
    on('whiteboard_clear', 'board', async ({ roomId }) => {
      if (!inRoom(socket, roomId)) return;
      const room = await Room.findById(roomId).select('createdBy');
      if (!room || !sameId(room.createdBy, myId)) return deny('Only the room creator can clear the whiteboard');
      const id = String(roomId);
      roomWhiteboardStates[id] = [];
      roomWhiteboardCost[id] = 0;
      socket.to(id).emit('whiteboard_clear', { userId: myId, username: currentUser.username });
      return undefined;
    });

    // Undo removes only the sender's own stroke.
    on('whiteboard_undo', 'board', ({ roomId, odStrokeId }) => {
      if (!inRoom(socket, roomId) || typeof odStrokeId !== 'string') return;
      const id = String(roomId);
      const strokes = roomWhiteboardStates[id] || [];
      const idx = strokes.findIndex((s) => s.id === odStrokeId && s.userId === myId);
      if (idx === -1) return;
      const [removed] = strokes.splice(idx, 1);
      roomWhiteboardCost[id] = Math.max(0, (roomWhiteboardCost[id] || 0) - strokeCost(removed));
      socket.to(id).emit('whiteboard_undo', { odStrokeId });
    });

    on('whiteboard_redo', 'draw', ({ roomId, stroke }) => {
      if (!inRoom(socket, roomId)) return undefined;
      const added = addStroke(roomId, stroke);
      if (added.error) return deny(added.error);
      if (added.stroke) socket.to(String(roomId)).emit('whiteboard_redo', { stroke: added.stroke });
      return undefined;
    });

    on('whiteboard_state_request', 'board', ({ roomId }) => {
      if (!inRoom(socket, roomId)) return;
      socket.emit('whiteboard_state_sync', { strokes: roomWhiteboardStates[String(roomId)] || [] });
    });

    // --- WebRTC 1-on-1 Call Signaling ---
    // The server tracks who is in a call with whom; answers, candidates, rejects and
    // hang-ups are only relayed between the two participants of that call.
    const validPeer = async (recipientId) =>
      isId(recipientId) && !sameId(recipientId, myId) && (await isRealUser(recipientId));

    /** The current call with `peerId`, or null. */
    const callWith = (peerId) => {
      const c = activeCall(myId);
      return c && c.peer === String(peerId) ? c : null;
    };

    on('call_user', 'call', async ({ recipientId, offer, callType }) => {
      const safeOffer = sanitizeDescription(offer, 'offer');
      if (!safeOffer || !(await validPeer(recipientId))) return deny('Cannot start this call');
      const peerId = String(recipientId);

      if (activeCall(myId)) return deny('You are already in a call');
      if (activeCall(peerId)) {
        socket.emit('call_rejected', { from: peerId, reason: 'busy' });
        return undefined;
      }

      const since = Date.now();
      calls.set(myId, { peer: peerId, role: 'caller', since, answered: false });
      calls.set(peerId, { peer: myId, role: 'callee', since, answered: false });

      io.to(peerId).emit('incoming_call', {
        from: { _id: currentUser._id, username: currentUser.username, avatar: currentUser.avatar || '' },
        offer: safeOffer,
        callType: callType === 'audio' ? 'audio' : 'video',
      });
      return undefined;
    });

    on('call_answer', 'signal', ({ recipientId, answer }) => {
      const safeAnswer = sanitizeDescription(answer, 'answer');
      const call = callWith(recipientId);
      if (!safeAnswer || !call || call.role !== 'callee' || call.answered) return undefined;
      call.answered = true;
      const peerSide = calls.get(call.peer);
      if (peerSide) peerSide.answered = true;
      io.to(call.peer).emit('call_answered', { from: myId, answer: safeAnswer });
      return undefined;
    });

    on('call_ice_candidate', 'signal', ({ recipientId, candidate }) => {
      const safeCandidate = sanitizeCandidate(candidate);
      const call = callWith(recipientId);
      if (!safeCandidate || !call) return;
      io.to(call.peer).emit('call_ice_candidate', { from: myId, candidate: safeCandidate });
    });

    on('call_reject', 'signal', ({ recipientId }) => {
      const call = callWith(recipientId);
      if (!call) return;
      endCall(myId);
      io.to(call.peer).emit('call_rejected', { from: myId });
    });

    on('call_end', 'signal', ({ recipientId }) => {
      const call = callWith(recipientId);
      if (!call) return;
      endCall(myId);
      io.to(call.peer).emit('call_ended', { from: myId });
    });

    // --- Leave Room ---
    on('leave_room', 'join', () => {
      removeFromRoom(socket, io);
    });

    // --- Disconnect ---
    socket.on('disconnect', () => {
      removeFromRoom(socket, io);
      const left = (socketsPerUser.get(myId) || 1) - 1;
      if (left <= 0) {
        socketsPerUser.delete(myId);
        // Last connection gone: hang up any call so the peer is not left waiting.
        const peer = endCall(myId);
        if (peer) io.to(peer).emit('call_ended', { from: myId });
      } else {
        socketsPerUser.set(myId, left);
      }
    });
  });
};

module.exports = socketHandler;
module.exports.evictFromRoom = evictFromRoom;
module.exports.disconnectSession = disconnectSession;
module.exports.disconnectUser = disconnectUser;
module.exports.refreshSocketUser = refreshSocketUser;

/** Distinct users currently in a room (for the lobby's "N online" pill). */
module.exports.onlineCountFor = (roomId) => new Set((roomUsers[String(roomId)] || []).map((u) => String(u.userId))).size;
