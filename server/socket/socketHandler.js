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
  io.on('connection', async (socket) => {
    // Authenticate socket connection via token
    const token = socket.handshake.auth?.token;
    if (!token) {
      socket.disconnect();
      return;
    }

    let currentUser;
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      currentUser = await User.findById(decoded.id).select('-password');
      if (!currentUser) {
        socket.disconnect();
        return;
      }
    } catch {
      socket.disconnect();
      return;
    }

    socket.currentUser = currentUser;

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
    socket.on('send_message', async ({ roomId, content, fileUrl, fileName, fileType }) => {
      try {
        if (!content?.trim() && !fileUrl) return;

        const message = await Message.create({
          room: roomId,
          sender: currentUser._id,
          content: content?.trim() || '',
          fileUrl: fileUrl || '',
          fileName: fileName || '',
          fileType: fileType || '',
        });

        await message.populate('sender', 'username avatar');

        const payload = {
          _id: message._id,
          content: message.content,
          fileUrl: message.fileUrl,
          fileName: message.fileName,
          fileType: message.fileType,
          sender: { _id: message.sender._id, username: message.sender.username, avatar: message.sender.avatar },
          room: roomId,
          isEdited: false,
          isDeleted: false,
          reactions: [],
          createdAt: message.createdAt,
        };

        io.to(roomId).emit('receive_message', payload);
      } catch (err) {
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // --- Send Direct Message ---
    socket.on('send_direct_message', async ({ recipientId, content, fileUrl, fileName, fileType }) => {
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
        });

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
          isEdited: false,
          isDeleted: false,
          reactions: [],
          createdAt: message.createdAt,
        };

        // Broadcast live to BOTH sender's user room and recipient's user room
        io.to(currentUser._id.toString()).to(recipientId.toString()).emit('receive_direct_message', payload);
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

        if (message.room) {
          io.to(message.room.toString()).emit('message_reacted', message);
        } else if (message.recipient) {
          io.to(currentUser._id.toString()).to(message.recipient.toString()).emit('message_reacted', message);
        }
      } catch (err) {
        socket.emit('error', { message: 'Failed to react to message' });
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
