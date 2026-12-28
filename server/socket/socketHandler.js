const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Message = require('../models/Message');
const Room = require('../models/Room');
const Conversation = require('../models/Conversation');

// Track online users per room: { roomId: Array of { userId, username, avatar, socketId } }
const roomUsers = {};

// Track whiteboard strokes per room: { roomId: Array of stroke objects }
const roomWhiteboardStates = {};

const socketHandler = (io) => {
  // Authenticate socket connection in middleware BEFORE 'connection' fires,
  // so event listeners (join_room, send_message, etc.) are registered synchronously
  // and never miss events emitted right on connect.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      return next(new Error('Authentication error: No token provided'));
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const currentUser = await User.findById(decoded.id).select('-password');
      if (!currentUser) {
        return next(new Error('Authentication error: User not found'));
      }
      socket.currentUser = currentUser;
      next();
    } catch {
      return next(new Error('Authentication error: Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const currentUser = socket.currentUser;

    // Join user's personal private room for Direct Messages
    socket.join(currentUser._id.toString());

    console.log(`Socket connected: ${currentUser.username} (${socket.id})`);

    // --- Join Room ---
    socket.on('join_room', async ({ roomId }) => {
      try {
        const room = await Room.findById(roomId);
        if (!room) return socket.emit('error', { message: 'Room not found' });

        // Leave previous room if any
        if (socket.currentRoom) {
          socket.leave(socket.currentRoom);
          leaveRoom(socket, io);
        }

        socket.join(roomId);
        socket.currentRoom = roomId;

        // Track user in room
        if (!roomUsers[roomId]) roomUsers[roomId] = [];
        roomUsers[roomId] = roomUsers[roomId].filter(
          (u) => u.socketId !== socket.id
        );
        roomUsers[roomId].push({
          userId: currentUser._id.toString(),
          username: currentUser.username,
          avatar: currentUser.avatar || '',
          socketId: socket.id,
        });

        // Broadcast updated user list
        io.to(roomId).emit('room_users', roomUsers[roomId]);

        console.log(`📥 ${currentUser.username} joined room: ${room.name}`);
      } catch (err) {
        socket.emit('error', { message: 'Failed to join room' });
      }
    });

    // --- Typing Indicators (Rooms) ---
    socket.on('typing', ({ roomId }) => {
      if (!roomId) return;
      socket.to(roomId).emit('user_typing', {
        userId: currentUser._id.toString(),
        username: currentUser.username,
        roomId,
      });
    });

    socket.on('stop_typing', ({ roomId }) => {
      if (!roomId) return;
      socket.to(roomId).emit('user_stop_typing', {
        userId: currentUser._id.toString(),
        username: currentUser.username,
        roomId,
      });
    });

    // --- Typing Indicators (Direct Messages) ---
    socket.on('typing_dm', ({ recipientId }) => {
      if (!recipientId) return;
      io.to(recipientId.toString()).emit('user_typing_dm', {
        senderId: currentUser._id.toString(),
        username: currentUser.username,
      });
    });

    socket.on('stop_typing_dm', ({ recipientId }) => {
      if (!recipientId) return;
      io.to(recipientId.toString()).emit('user_stop_typing_dm', {
        senderId: currentUser._id.toString(),
      });
    });

    // --- Send Room Message ---
    socket.on('send_message', async ({ roomId, content, fileUrl, fileName, fileType, parentMessageId }) => {
      try {
        if (!content?.trim() && !fileUrl) return;

        const message = await Message.create({
          room: roomId,
          sender: currentUser._id,
          content: content?.trim() || '',
          fileUrl: fileUrl || '',
          fileName: fileName || '',
          fileType: fileType || '',
          parentMessage: parentMessageId || null,
        });

        if (parentMessageId) {
          await Message.findByIdAndUpdate(parentMessageId, { $inc: { replyCount: 1 } });
        }

        await message.populate('sender', 'username avatar');

        const payload = {
          _id: message._id,
          content: message.content,
          fileUrl: message.fileUrl,
          fileName: message.fileName,
          fileType: message.fileType,
          sender: { _id: message.sender._id, username: message.sender.username, avatar: message.sender.avatar },
          room: roomId,
          parentMessage: parentMessageId || null,
          replyCount: 0,
          isEdited: false,
          isDeleted: false,
          reactions: [],
          readBy: [],
          createdAt: message.createdAt,
        };

        io.to(roomId).emit('receive_message', payload);
        if (parentMessageId) {
          io.to(roomId).emit('message_reply_added', { parentMessageId, reply: payload });
        }
      } catch (err) {
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // --- Send Direct Message ---
    socket.on('send_direct_message', async ({ recipientId, content, fileUrl, fileName, fileType, parentMessageId }) => {
      try {
        if ((!content?.trim() && !fileUrl) || !recipientId) return;

        // Find or create conversation
        let conversation = await Conversation.findOne({
          participants: { $all: [currentUser._id, recipientId] },
        });

        if (!conversation) {
          conversation = await Conversation.create({
            participants: [currentUser._id, recipientId],
          });
        }

        const message = await Message.create({
          conversation: conversation._id,
          recipient: recipientId,
          sender: currentUser._id,
          content: content?.trim() || '',
          fileUrl: fileUrl || '',
          fileName: fileName || '',
          fileType: fileType || '',
          parentMessage: parentMessageId || null,
        });

        if (parentMessageId) {
          await Message.findByIdAndUpdate(parentMessageId, { $inc: { replyCount: 1 } });
        }

        conversation.lastMessage = message._id;
        await conversation.save();

        await message.populate('sender', 'username avatar');

        const payload = {
          _id: message._id,
          content: message.content,
          fileUrl: message.fileUrl,
          fileName: message.fileName,
          fileType: message.fileType,
          sender: { _id: message.sender._id, username: message.sender.username, avatar: message.sender.avatar },
          recipientId,
          conversationId: conversation._id,
          parentMessage: parentMessageId || null,
          replyCount: 0,
          isEdited: false,
          isDeleted: false,
          reactions: [],
          readBy: [],
          createdAt: message.createdAt,
        };

        // Broadcast live to BOTH sender's user room and recipient's user room
        io.to(currentUser._id.toString()).to(recipientId.toString()).emit('receive_direct_message', payload);
        if (parentMessageId) {
          io.to(currentUser._id.toString()).to(recipientId.toString()).emit('message_reply_added', { parentMessageId, reply: payload });
        }
      } catch (err) {
        socket.emit('error', { message: 'Failed to send direct message' });
      }
    });

    // --- Edit Message ---
    socket.on('edit_message', async ({ messageId, content }) => {
      try {
        const message = await Message.findById(messageId);
        if (!message || message.sender.toString() !== currentUser._id.toString()) return;

        message.content = content.trim();
        message.isEdited = true;
        await message.save();
        await message.populate('sender', 'username avatar');
        await message.populate('readBy.user', 'username avatar');
        await message.populate('reactions.users', 'username avatar');

        if (message.room) {
          io.to(message.room.toString()).emit('message_updated', message);
        } else if (message.recipient) {
          io.to(currentUser._id.toString()).to(message.recipient.toString()).emit('message_updated', message);
        }
      } catch (err) {
        socket.emit('error', { message: 'Failed to edit message' });
      }
    });

    // --- Delete Message ---
    socket.on('delete_message', async ({ messageId }) => {
      try {
        const message = await Message.findById(messageId);
        if (!message || message.sender.toString() !== currentUser._id.toString()) return;

        message.isDeleted = true;
        message.content = 'This message was deleted';
        await message.save();
        await message.populate('sender', 'username avatar');
        await message.populate('readBy.user', 'username avatar');
        await message.populate('reactions.users', 'username avatar');

        if (message.room) {
          io.to(message.room.toString()).emit('message_deleted', message);
        } else if (message.recipient) {
          io.to(currentUser._id.toString()).to(message.recipient.toString()).emit('message_deleted', message);
        }
      } catch (err) {
        socket.emit('error', { message: 'Failed to delete message' });
      }
    });

    // --- React to Message ---
    socket.on('react_message', async ({ messageId, emoji }) => {
      try {
        const message = await Message.findById(messageId);
        if (!message) return;

        const userId = currentUser._id;
        let reactionGroup = message.reactions.find((r) => r.emoji === emoji);

        if (reactionGroup) {
          const userIndex = reactionGroup.users.indexOf(userId);
          if (userIndex > -1) {
            reactionGroup.users.splice(userIndex, 1);
            if (reactionGroup.users.length === 0) {
              message.reactions = message.reactions.filter((r) => r.emoji !== emoji);
            }
          } else {
            reactionGroup.users.push(userId);
          }
        } else {
          message.reactions.push({ emoji, users: [userId] });
        }

        await message.save();
        await message.populate('sender', 'username avatar');
        await message.populate('readBy.user', 'username avatar');
        await message.populate('reactions.users', 'username avatar');

        if (message.room) {
          io.to(message.room.toString()).emit('message_reacted', message);
        } else if (message.recipient) {
          io.to(currentUser._id.toString()).to(message.recipient.toString()).emit('message_reacted', message);
        }
      } catch (err) {
        socket.emit('error', { message: 'Failed to react to message' });
      }
    });

    // --- Pin / Unpin Message ---
    socket.on('pin_message', async ({ messageId }) => {
      try {
        const message = await Message.findById(messageId);
        if (!message || message.isDeleted) return;

        message.isPinned = !message.isPinned;
        message.pinnedBy = message.isPinned ? currentUser._id : null;
        message.pinnedAt = message.isPinned ? new Date() : null;

        await message.save();
        await message.populate('sender', 'username avatar');
        await message.populate('readBy.user', 'username avatar');
        await message.populate('reactions.users', 'username avatar');
        await message.populate('pinnedBy', 'username');

        if (message.room) {
          io.to(message.room.toString()).emit('message_pinned', message);
        } else if (message.recipient) {
          io.to(currentUser._id.toString()).to(message.recipient.toString()).emit('message_pinned', message);
        }
      } catch (err) {
        socket.emit('error', { message: 'Failed to pin message' });
      }
    });

    // --- Read Receipts (Mark Messages Read) ---
    socket.on('mark_messages_read', async ({ messageIds, roomId, recipientId }) => {
      try {
        if (!messageIds || !messageIds.length) return;
        const userId = currentUser._id;
        const readAt = new Date();

        await Message.updateMany(
          {
            _id: { $in: messageIds },
            'readBy.user': { $ne: userId },
          },
          {
            $push: {
              readBy: { user: userId, readAt },
            },
          }
        );

        const readPayload = {
          messageIds,
          user: {
            _id: userId.toString(),
            username: currentUser.username,
            avatar: currentUser.avatar || '',
          },
          readAt,
        };

        if (roomId) {
          socket.to(roomId).emit('messages_read', readPayload);
        } else if (recipientId) {
          io.to(recipientId.toString()).emit('messages_read', readPayload);
        }
      } catch (err) {
        console.error('Failed to mark messages read:', err);
      }
    });

    // --- Whiteboard: Draw ---
    socket.on('whiteboard_draw', ({ roomId, stroke }) => {
      if (!roomId || !stroke) return;
      // Store stroke in server memory for late-joiner sync
      if (!roomWhiteboardStates[roomId]) roomWhiteboardStates[roomId] = [];
      roomWhiteboardStates[roomId].push(stroke);
      // Broadcast to other users in the room
      socket.to(roomId).emit('whiteboard_draw', { stroke });
    });

    // --- Whiteboard: Cursor ---
    socket.on('whiteboard_cursor', ({ roomId, cursor }) => {
      if (!roomId || !cursor) return;
      socket.to(roomId).emit('whiteboard_cursor', {
        cursor: {
          ...cursor,
          userId: currentUser._id.toString(),
          username: currentUser.username,
        },
      });
    });

    // --- Whiteboard: Clear ---
    socket.on('whiteboard_clear', ({ roomId }) => {
      if (!roomId) return;
      roomWhiteboardStates[roomId] = [];
      socket.to(roomId).emit('whiteboard_clear', {
        userId: currentUser._id.toString(),
        username: currentUser.username,
      });
    });

    // --- Whiteboard: Undo ---
    socket.on('whiteboard_undo', ({ roomId, odStrokeId }) => {
      if (!roomId) return;
      // Remove the stroke from server state
      if (roomWhiteboardStates[roomId]) {
        roomWhiteboardStates[roomId] = roomWhiteboardStates[roomId].filter(
          (s) => s.id !== odStrokeId
        );
      }
      socket.to(roomId).emit('whiteboard_undo', { odStrokeId });
    });

    // --- Whiteboard: Redo ---
    socket.on('whiteboard_redo', ({ roomId, stroke }) => {
      if (!roomId || !stroke) return;
      if (!roomWhiteboardStates[roomId]) roomWhiteboardStates[roomId] = [];
      roomWhiteboardStates[roomId].push(stroke);
      socket.to(roomId).emit('whiteboard_redo', { stroke });
    });

    // --- Whiteboard: State Request (late joiner) ---
    socket.on('whiteboard_state_request', ({ roomId }) => {
      if (!roomId) return;
      const strokes = roomWhiteboardStates[roomId] || [];
      socket.emit('whiteboard_state_sync', { strokes });
    });

    // --- WebRTC 1-on-1 Call Signaling ---
    socket.on('call_user', ({ recipientId, offer, callType }) => {
      if (!recipientId || !offer) return;
      io.to(recipientId.toString()).emit('incoming_call', {
        from: {
          _id: currentUser._id,
          username: currentUser.username,
          avatar: currentUser.avatar || '',
        },
        offer,
        callType: callType || 'video',
      });
    });

    socket.on('call_answer', ({ recipientId, answer }) => {
      if (!recipientId || !answer) return;
      io.to(recipientId.toString()).emit('call_answered', {
        from: currentUser._id.toString(),
        answer,
      });
    });

    socket.on('call_ice_candidate', ({ recipientId, candidate }) => {
      if (!recipientId || !candidate) return;
      io.to(recipientId.toString()).emit('call_ice_candidate', {
        from: currentUser._id.toString(),
        candidate,
      });
    });

    socket.on('call_reject', ({ recipientId }) => {
      if (!recipientId) return;
      io.to(recipientId.toString()).emit('call_rejected', {
        from: currentUser._id.toString(),
      });
    });

    socket.on('call_end', ({ recipientId }) => {
      if (!recipientId) return;
      io.to(recipientId.toString()).emit('call_ended', {
        from: currentUser._id.toString(),
      });
    });

    // --- Leave Room ---
    socket.on('leave_room', () => {
      leaveRoom(socket, io);
    });

    // --- Disconnect ---
    socket.on('disconnect', () => {
      console.log(`❌ Socket disconnected: ${currentUser.username}`);
      leaveRoom(socket, io);
    });
  });
};

function leaveRoom(socket, io) {
  const roomId = socket.currentRoom;
  if (!roomId) return;

  if (roomUsers[roomId]) {
    roomUsers[roomId] = roomUsers[roomId].filter(
      (u) => u.socketId !== socket.id
    );
    io.to(roomId).emit('room_users', roomUsers[roomId]);

    // Clean up whiteboard state when room is empty
    if (roomUsers[roomId].length === 0) {
      delete roomWhiteboardStates[roomId];
    }
  }

  socket.currentRoom = null;
}

module.exports = socketHandler;
