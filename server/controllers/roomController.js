const Room = require('../models/Room');
const Message = require('../models/Message');
const User = require('../models/User');

// @desc  Get all rooms
// @route GET /api/rooms
const getRooms = async (req, res) => {
  try {
    const rooms = await Room.find()
      .populate('createdBy', 'username')
      .sort({ createdAt: -1 });
    res.json(rooms);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Create a new room
// @route POST /api/rooms
const createRoom = async (req, res) => {
  try {
    const { name, description, isPrivate, password } = req.body;

    if (!name) {
      return res.status(400).json({ message: 'Room name is required' });
    }

    if (isPrivate && (!password || password.trim().length < 3)) {
      return res.status(400).json({ message: 'Private rooms require a password of at least 3 characters' });
    }

    const roomExists = await Room.findOne({ name: name.trim() });
    if (roomExists) {
      return res.status(400).json({ message: 'Room name already exists' });
    }

    const room = await Room.create({
      name: name.trim(),
      description: description?.trim() || '',
      isPrivate: Boolean(isPrivate),
      password: isPrivate && password ? password.trim() : null,
      createdBy: req.user._id,
    });

    await room.populate('createdBy', 'username');
    res.status(201).json(room);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Verify private room password
// @route POST /api/rooms/:id/verify
const verifyRoomPassword = async (req, res) => {
  try {
    const { password } = req.body;
    const room = await Room.findById(req.params.id).select('+password');

    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    if (!room.isPrivate) {
      return res.json({ success: true, message: 'Room is public' });
    }

    if (!password) {
      return res.status(400).json({ message: 'Room password is required' });
    }

    const isMatch = await room.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Incorrect room password' });
    }

    res.json({ success: true, message: 'Password verified' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Get messages for a room
// @route GET /api/rooms/:id/messages
const getRoomMessages = async (req, res) => {
  try {
    const messages = await Message.find({ room: req.params.id })
      .populate('sender', 'username avatar')
      .populate('readBy.user', 'username avatar')
      .populate('reactions.users', 'username avatar')
      .sort({ createdAt: 1 })
      .limit(100);

    res.json(messages);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Update a message
// @route PUT /api/rooms/messages/:messageId
const updateMessage = async (req, res) => {
  try {
    const { content } = req.body;
    const message = await Message.findById(req.params.messageId);

    if (!message) {
      return res.status(404).json({ message: 'Message not found' });
    }

    if (message.sender.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to edit this message' });
    }

    if (!content?.trim()) {
      return res.status(400).json({ message: 'Content cannot be empty' });
    }

    message.content = content.trim();
    message.isEdited = true;
    await message.save();
    await message.populate('sender', 'username avatar');
    await message.populate('reactions.users', 'username avatar');

    res.json(message);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Delete a message
// @route DELETE /api/rooms/messages/:messageId
const deleteMessage = async (req, res) => {
  try {
    const message = await Message.findById(req.params.messageId);

    if (!message) {
      return res.status(404).json({ message: 'Message not found' });
    }

    if (message.sender.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to delete this message' });
    }

    message.isDeleted = true;
    message.content = 'This message was deleted';
    await message.save();
    await message.populate('sender', 'username avatar');
    await message.populate('reactions.users', 'username avatar');

    res.json(message);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Toggle reaction on a message
// @route POST /api/rooms/messages/:messageId/react
const reactToMessage = async (req, res) => {
  try {
    const { emoji } = req.body;
    if (!emoji) return res.status(400).json({ message: 'Emoji is required' });

    const message = await Message.findById(req.params.messageId);
    if (!message) return res.status(404).json({ message: 'Message not found' });

    const userId = req.user._id;

    // Check if reaction for this emoji exists
    let reactionGroup = message.reactions.find((r) => r.emoji === emoji);

    if (reactionGroup) {
      const userIndex = reactionGroup.users.indexOf(userId);
      if (userIndex > -1) {
        // Toggle OFF: Remove user
        reactionGroup.users.splice(userIndex, 1);
        if (reactionGroup.users.length === 0) {
          message.reactions = message.reactions.filter((r) => r.emoji !== emoji);
        }
      } else {
        // Toggle ON: Add user
        reactionGroup.users.push(userId);
      }
    } else {
      // Add new reaction group
      message.reactions.push({ emoji, users: [userId] });
    }

    await message.save();
    await message.populate('sender', 'username avatar');
    await message.populate('reactions.users', 'username avatar');

    res.json(message);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Upload a file attachment
// @route POST /api/rooms/upload
const uploadFile = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const host = req.get('host');
    const protocol = req.protocol;
    const fileUrl = `${protocol}://${host}/uploads/${req.file.filename}`;

    res.json({
      fileUrl,
      fileName: req.file.originalname,
      fileType: req.file.mimetype,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Search messages in a room
// @route GET /api/rooms/:id/messages/search?q=query
const searchMessages = async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || !q.trim()) {
      return res.status(400).json({ message: 'Search query is required' });
    }

    const query = q.trim();
    const roomId = req.params.id;

    // Use regex for partial matching (more flexible than $text for short queries)
    const messages = await Message.find({
      room: roomId,
      isDeleted: { $ne: true },
      content: { $regex: query, $options: 'i' },
    })
      .populate('sender', 'username avatar')
      .populate('readBy.user', 'username avatar')
      .sort({ createdAt: -1 })
      .limit(50);

    res.json(messages);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Get thread replies for a message
// @route GET /api/rooms/messages/:messageId/replies
const getMessageReplies = async (req, res) => {
  try {
    const parent = await Message.findById(req.params.messageId)
      .populate('sender', 'username avatar')
      .populate('readBy.user', 'username avatar');

    if (!parent) {
      return res.status(404).json({ message: 'Parent message not found' });
    }

    const replies = await Message.find({ parentMessage: req.params.messageId })
      .populate('sender', 'username avatar')
      .populate('readBy.user', 'username avatar')
      .populate('reactions.users', 'username avatar')
      .sort({ createdAt: 1 });

    res.json({ parent, replies });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Get pinned messages for a room
// @route GET /api/rooms/:id/pinned
const getPinnedMessages = async (req, res) => {
  try {
    const pinned = await Message.find({
      room: req.params.id,
      isPinned: true,
      isDeleted: { $ne: true },
    })
      .populate('sender', 'username avatar')
      .populate('pinnedBy', 'username')
      .sort({ pinnedAt: -1 });

    res.json(pinned);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Toggle star/bookmark on a message for current user
// @route POST /api/rooms/messages/:messageId/star
const toggleStarMessage = async (req, res) => {
  try {
    const message = await Message.findById(req.params.messageId);
    if (!message) {
      return res.status(404).json({ message: 'Message not found' });
    }

    const userId = req.user._id.toString();
    const alreadyStarred = message.starredBy.some((id) => id.toString() === userId);

    if (alreadyStarred) {
      message.starredBy = message.starredBy.filter((id) => id.toString() !== userId);
    } else {
      message.starredBy.push(req.user._id);
    }

    await message.save();
    res.json({
      messageId: message._id,
      starred: !alreadyStarred,
      starredBy: message.starredBy,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Get all starred/bookmarked messages for current user
// @route GET /api/rooms/messages/starred
const getStarredMessages = async (req, res) => {
  try {
    const starred = await Message.find({
      starredBy: req.user._id,
      isDeleted: { $ne: true },
    })
      .populate('sender', 'username avatar')
      .populate('room', 'name')
      .sort({ createdAt: -1 })
      .limit(50);

    res.json(starred);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Update room details (creator only)
// @route PUT /api/rooms/:id
const updateRoom = async (req, res) => {
  try {
    const { name, description, isPrivate, password } = req.body;
    const room = await Room.findById(req.params.id).select('+password');

    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    if (room.createdBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Only the room creator can edit this room' });
    }

    if (name && name.trim() !== room.name) {
      const duplicate = await Room.findOne({ name: name.trim(), _id: { $ne: room._id } });
      if (duplicate) {
        return res.status(400).json({ message: 'Room name already exists' });
      }
      room.name = name.trim();
    }

    if (description !== undefined) {
      room.description = description.trim();
    }

    if (isPrivate !== undefined) {
      room.isPrivate = Boolean(isPrivate);
      if (!room.isPrivate) {
        room.password = null;
      } else if (password && password.trim().length > 0) {
        if (password.trim().length < 3) {
          return res.status(400).json({ message: 'Private rooms require a password of at least 3 characters' });
        }
        room.password = password.trim();
      } else if (!room.password) {
        return res.status(400).json({ message: 'Please set a password for the private room' });
      }
    }

    await room.save();
    await room.populate('createdBy', 'username');

    const safeRoom = room.toObject();
    delete safeRoom.password;
    res.json(safeRoom);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Delete a room and its messages (creator only)
// @route DELETE /api/rooms/:id
const deleteRoom = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    if (room.createdBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Only the room creator can delete this room' });
    }

    await Message.deleteMany({ room: room._id });
    await room.deleteOne();

    res.json({ message: 'Room deleted', roomId: req.params.id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc  Get room members with roles (Creator, Member)
// @route GET /api/rooms/:id/members
const getRoomMembers = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).populate('createdBy', 'username avatar');
    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    const senderIds = await Message.distinct('sender', { room: room._id });
    const memberUsers = await User.find({
      _id: { $in: senderIds, $ne: room.createdBy._id },
    }).select('username avatar');

    const members = [
      {
        _id: room.createdBy._id,
        username: room.createdBy.username,
        avatar: room.createdBy.avatar || '',
        role: 'Creator',
      },
      ...memberUsers.map((u) => ({
        _id: u._id,
        username: u.username,
        avatar: u.avatar || '',
        role: 'Member',
      })),
    ];

    res.json(members);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  getRooms,
  createRoom,
  verifyRoomPassword,
  getRoomMessages,
  updateMessage,
  deleteMessage,
  reactToMessage,
  uploadFile,
  searchMessages,
  getMessageReplies,
  getPinnedMessages,
  toggleStarMessage,
  getStarredMessages,
  updateRoom,
  deleteRoom,
  getRoomMembers,
};
