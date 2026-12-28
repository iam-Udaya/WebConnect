const Room = require('../models/Room');
const Message = require('../models/Message');
const User = require('../models/User');
const { serverError } = require('../utils/http');
const {
  canAccessMessage,
  filterAccessibleMessages,
  hasRoomAccess,
  serializeRoom,
} = require('../utils/access');
const {
  isId,
  sameId,
  escapeRegex,
  isValidEmoji,
  isVisibleText,
  ROOM_PASSWORD_MIN,
} = require('../utils/validate');
const { presentMessage, presentMessages, parsePage, loadHistoryPage } = require('../utils/present');
const { evictFromRoom, onlineCountFor } = require('../socket/socketHandler');
const { toggleReaction } = require('../utils/reactions');
const { softDeleteMessage, deleteRoomMessages } = require('../utils/messages');

const ROOM_PASSWORD_RULES = `Private rooms require a password of at least ${ROOM_PASSWORD_MIN} characters`;
const SEARCH_MAX_LENGTH = 100;
const MAX_ROOMS_PER_USER = Math.max(1, Number(process.env.MAX_ROOMS_PER_USER) || 20);

const HISTORY_POPULATE = [
  { path: 'sender', select: 'username avatar' },
  { path: 'readBy.user', select: 'username avatar' },
  { path: 'reactions.users', select: 'username avatar' },
];

/** Validates a room name/description pair; returns an error message or null. */
function roomTextError(name, description) {
  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim()) return 'Room name is required';
    if (!isVisibleText(name)) return 'Room name contains invisible or control characters';
  }
  if (description !== undefined) {
    if (typeof description !== 'string') return 'Invalid description';
    if (!isVisibleText(description.replace(/\n/g, ' '))) return 'Description contains invisible or control characters';
  }
  return null;
}

const nameTaken = (name, exceptId) =>
  Room.exists({ nameLower: name.trim().toLowerCase(), ...(exceptId ? { _id: { $ne: exceptId } } : {}) });

const MESSAGE_NOT_FOUND = { message: 'Message not found' };

/** Loads a message only if the caller may see it; otherwise responds 404 (never reveals existence). */
async function loadAccessibleMessage(req, res) {
  const { messageId } = req.params;
  if (!isId(messageId)) {
    res.status(400).json({ message: 'Invalid message id' });
    return null;
  }
  const message = await Message.findById(messageId);
  if (!message || !(await canAccessMessage(message, req.user._id))) {
    res.status(404).json(MESSAGE_NOT_FOUND);
    return null;
  }
  return message;
}

// @desc  Get all rooms (private rooms are listed, but contents need membership)
// @route GET /api/rooms
const getRooms = async (req, res) => {
  try {
    const rooms = await Room.find()
      .populate('createdBy', 'username')
      .sort({ createdAt: -1 });
    res.json(rooms.map((r) => ({ ...serializeRoom(r, req.user._id), onlineCount: onlineCountFor(r._id) })));
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Create a new room
// @route POST /api/rooms
const createRoom = async (req, res) => {
  try {
    const { name, description, isPrivate, password } = req.body || {};

    const textError = roomTextError(name ?? '', description);
    if (textError) return res.status(400).json({ message: textError });

    const owned = await Room.countDocuments({ createdBy: req.user._id });
    if (owned >= MAX_ROOMS_PER_USER) {
      return res.status(400).json({ message: `You can create at most ${MAX_ROOMS_PER_USER} rooms. Delete one first.` });
    }

    const makePrivate = isPrivate === true;
    if (makePrivate && (typeof password !== 'string' || password.trim().length < ROOM_PASSWORD_MIN)) {
      return res.status(400).json({ message: ROOM_PASSWORD_RULES });
    }

    if (await nameTaken(name)) {
      return res.status(400).json({ message: 'Room name already exists' });
    }

    const room = await Room.create({
      name: name.trim(),
      description: description?.trim() || '',
      isPrivate: makePrivate,
      password: makePrivate ? password.trim() : null,
      createdBy: req.user._id,
      members: [req.user._id],
    });

    await room.populate('createdBy', 'username');
    res.status(201).json(serializeRoom(room, req.user._id));
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: Object.values(error.errors)[0]?.message || 'Invalid room' });
    }
    if (error.code === 11000) return res.status(400).json({ message: 'Room name already exists' });
    return serverError(res, error);
  }
};

// @desc  Verify private room password and grant membership
// @route POST /api/rooms/:id/verify
const verifyRoomPassword = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid room id' });
    const { password } = req.body || {};
    const room = await Room.findById(req.params.id).select('+password');

    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    if (!room.isPrivate || hasRoomAccess(room, req.user._id)) {
      return res.json({ success: true, message: 'Access granted' });
    }

    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Room password is required' });
    }

    const isMatch = await room.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Incorrect room password' });
    }

    // The server, not the browser, now remembers that this user may enter.
    await Room.updateOne({ _id: room._id }, { $addToSet: { members: req.user._id } });

    res.json({ success: true, message: 'Password verified' });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Leave a room (removes membership; private rooms then need the password again)
// @route POST /api/rooms/:id/leave
const leaveRoom = async (req, res) => {
  try {
    const room = req.room;
    if (sameId(room.createdBy, req.user._id)) {
      return res.status(400).json({ message: 'The room creator cannot leave. Delete the room instead.' });
    }
    await Room.updateOne({ _id: room._id }, { $pull: { members: req.user._id } });
    evictFromRoom(req.app.get('io'), String(room._id), {
      reason: 'left',
      shouldEvict: (userId) => sameId(userId, req.user._id),
    });
    res.json({ success: true, roomId: room._id });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Get messages for a room
// @route GET /api/rooms/:id/messages
const getRoomMessages = async (req, res) => {
  try {
    // Newest page first (?before=<oldest id shown> loads older ones), oldest -> newest
    // within the page, thread replies excluded.
    const page = parsePage(req.query);
    if (page.error) return res.status(400).json({ message: page.error });
    const messages = await loadHistoryPage(Message, { room: req.room._id }, page, HISTORY_POPULATE);
    res.json(presentMessages(messages, req.user._id));
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Update a message
// @route PUT /api/rooms/messages/:messageId
const updateMessage = async (req, res) => {
  try {
    if (!isId(req.params.messageId)) return res.status(400).json({ message: 'Invalid message id' });
    const { content } = req.body || {};
    const message = await Message.findById(req.params.messageId);

    if (!message) {
      return res.status(404).json(MESSAGE_NOT_FOUND);
    }

    if (!sameId(message.sender, req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to edit this message' });
    }

    if (message.isDeleted) {
      return res.status(400).json({ message: 'Deleted messages cannot be edited' });
    }

    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ message: 'Content cannot be empty' });
    }

    message.content = content.trim();
    message.isEdited = true;
    await message.save();
    await message.populate('sender', 'username avatar');
    await message.populate('reactions.users', 'username avatar');

    res.json(presentMessage(message, req.user._id));
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: 'Message is too long' });
    return serverError(res, error);
  }
};

// @desc  Delete a message
// @route DELETE /api/rooms/messages/:messageId
const deleteMessage = async (req, res) => {
  try {
    if (!isId(req.params.messageId)) return res.status(400).json({ message: 'Invalid message id' });
    const message = await Message.findById(req.params.messageId);

    if (!message) {
      return res.status(404).json(MESSAGE_NOT_FOUND);
    }

    if (!sameId(message.sender, req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to delete this message' });
    }

    await softDeleteMessage(message);
    await message.populate('sender', 'username avatar');
    await message.populate('reactions.users', 'username avatar');

    res.json(presentMessage(message, req.user._id));
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Toggle reaction on a message
// @route POST /api/rooms/messages/:messageId/react
const reactToMessage = async (req, res) => {
  try {
    const { emoji } = req.body || {};
    if (!isValidEmoji(emoji)) return res.status(400).json({ message: 'A single emoji is required' });

    const message = await loadAccessibleMessage(req, res);
    if (!message) return;

    const err = toggleReaction(message, req.user._id, emoji);
    if (err) return res.status(400).json({ message: err });

    await message.save();
    await message.populate('sender', 'username avatar');
    await message.populate('reactions.users', 'username avatar');

    res.json(presentMessage(message, req.user._id));
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Upload a file attachment
// @route POST /api/rooms/upload
const uploadFile = async (req, res) => {
  try {
    // The client sends uploadId with its message; URL, name and type stay server-side.
    // The upload is not viewable until it is attached to a message.
    const { upload } = req;
    res.status(201).json({
      uploadId: upload._id,
      fileName: upload.originalName,
      fileType: upload.mimeType,
      size: upload.size,
    });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Search messages in a room
// @route GET /api/rooms/:id/messages/search?q=query
const searchMessages = async (req, res) => {
  try {
    const { q } = req.query;
    if (typeof q !== 'string' || !q.trim()) {
      return res.status(400).json({ message: 'Search query is required' });
    }
    if (q.length > SEARCH_MAX_LENGTH) {
      return res.status(400).json({ message: `Search query cannot exceed ${SEARCH_MAX_LENGTH} characters` });
    }

    // Escaped: the query is matched literally, never interpreted as a pattern.
    const messages = await Message.find({
      room: req.room._id,
      isDeleted: { $ne: true },
      content: { $regex: escapeRegex(q.trim()), $options: 'i' },
    })
      .populate('sender', 'username avatar')
      .populate('readBy.user', 'username avatar')
      .sort({ createdAt: -1 })
      .limit(50);

    res.json(presentMessages(messages, req.user._id));
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Get thread replies for a message
// @route GET /api/rooms/messages/:messageId/replies
const getMessageReplies = async (req, res) => {
  try {
    const accessible = await loadAccessibleMessage(req, res);
    if (!accessible) return;

    const parent = await Message.findById(accessible._id)
      .populate('sender', 'username avatar')
      .populate('readBy.user', 'username avatar');

    const replies = await Message.find({ parentMessage: accessible._id })
      .populate('sender', 'username avatar')
      .populate('readBy.user', 'username avatar')
      .populate('reactions.users', 'username avatar')
      .sort({ createdAt: 1 });

    res.json({ parent: presentMessage(parent, req.user._id), replies: presentMessages(replies, req.user._id) });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Get pinned messages for a room
// @route GET /api/rooms/:id/pinned
const getPinnedMessages = async (req, res) => {
  try {
    const pinned = await Message.find({
      room: req.room._id,
      isPinned: true,
      isDeleted: { $ne: true },
    })
      .populate('sender', 'username avatar')
      .populate('pinnedBy', 'username')
      .sort({ pinnedAt: -1 });

    res.json(presentMessages(pinned, req.user._id));
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Toggle star/bookmark on a message for current user
// @route POST /api/rooms/messages/:messageId/star
const toggleStarMessage = async (req, res) => {
  try {
    const message = await loadAccessibleMessage(req, res);
    if (!message) return;

    const userId = req.user._id;
    const alreadyStarred = message.starredBy.some((id) => sameId(id, userId));

    // Atomic update; only the caller's own entry is ever touched.
    await Message.updateOne(
      { _id: message._id },
      alreadyStarred ? { $pull: { starredBy: userId } } : { $addToSet: { starredBy: userId } }
    );

    // Only reveals whether *you* starred it, never who else did.
    res.json({ messageId: message._id, starred: !alreadyStarred });
  } catch (error) {
    return serverError(res, error);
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

    // A star does not outlive access: drop messages from rooms the user has left or lost.
    res.json(presentMessages(await filterAccessibleMessages(starred, req.user._id), req.user._id));
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Update room details (creator only)
// @route PUT /api/rooms/:id
const updateRoom = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid room id' });
    const { name, description, isPrivate, password } = req.body || {};
    const room = await Room.findById(req.params.id).select('+password');

    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    if (!sameId(room.createdBy, req.user._id)) {
      return res.status(403).json({ message: 'Only the room creator can edit this room' });
    }

    const textError = roomTextError(name, description);
    if (textError) return res.status(400).json({ message: textError });

    if (name !== undefined) {
      if (name.trim() !== room.name) {
        if (await nameTaken(name, room._id)) {
          return res.status(400).json({ message: 'Room name already exists' });
        }
        room.name = name.trim();
      }
    }

    if (description !== undefined) {
      room.description = description.trim();
    }

    if (password !== undefined && password !== null && typeof password !== 'string') {
      return res.status(400).json({ message: 'Invalid password' });
    }

    const wasPrivate = room.isPrivate;
    let resetMembers = false;

    if (isPrivate !== undefined) {
      room.isPrivate = isPrivate === true;
      if (!room.isPrivate) {
        room.password = null;
      } else if (password && password.trim().length > 0) {
        if (password.trim().length < ROOM_PASSWORD_MIN) {
          return res.status(400).json({ message: ROOM_PASSWORD_RULES });
        }
        room.password = password.trim();
        resetMembers = true; // new password: everyone must re-enter it
      } else if (!room.password) {
        return res.status(400).json({ message: 'Please set a password for the private room' });
      }
    }

    // Going public -> private: people who joined while it was public must not keep access.
    if (room.isPrivate && !wasPrivate) resetMembers = true;
    if (resetMembers) room.members = [room.createdBy];

    await room.save();
    await room.populate('createdBy', 'username');

    if (resetMembers) {
      evictFromRoom(req.app.get('io'), String(room._id), {
        reason: 'password_changed',
        shouldEvict: (userId) => !sameId(userId, room.createdBy),
      });
    }

    res.json(serializeRoom(room, req.user._id));
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: Object.values(error.errors)[0]?.message || 'Invalid room' });
    }
    if (error.code === 11000) return res.status(400).json({ message: 'Room name already exists' });
    return serverError(res, error);
  }
};

// @desc  Delete a room and its messages (creator only)
// @route DELETE /api/rooms/:id
const deleteRoom = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid room id' });
    const room = await Room.findById(req.params.id);
    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    if (!sameId(room.createdBy, req.user._id)) {
      return res.status(403).json({ message: 'Only the room creator can delete this room' });
    }

    await deleteRoomMessages(room._id);
    await room.deleteOne();

    // Nobody may keep posting into a room that no longer exists.
    const io = req.app.get('io');
    evictFromRoom(io, String(room._id), { reason: 'deleted', shouldEvict: () => true });
    // The room list is visible to everyone, so everyone drops it from their sidebar.
    if (io) io.emit('room_removed', { roomId: String(room._id) });

    res.json({ message: 'Room deleted', roomId: req.params.id });
  } catch (error) {
    return serverError(res, error);
  }
};

// @desc  Get room members with roles (Creator, Member)
// @route GET /api/rooms/:id/members
const getRoomMembers = async (req, res) => {
  try {
    const room = await Room.findById(req.room._id)
      .populate('createdBy', 'username avatar')
      .populate('members', 'username avatar');

    const creator = room.createdBy;
    const others = (room.members || []).filter((m) => m && !sameId(m, creator));

    const members = [
      ...(creator
        ? [{ _id: creator._id, username: creator.username, avatar: creator.avatar || '', role: 'Creator' }]
        : []),
      ...others.map((u) => ({ _id: u._id, username: u.username, avatar: u.avatar || '', role: 'Member' })),
    ];

    res.json(members);
  } catch (error) {
    return serverError(res, error);
  }
};

module.exports = {
  getRooms,
  createRoom,
  verifyRoomPassword,
  leaveRoom,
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
