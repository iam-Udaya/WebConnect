/**
 * Central authorization rules. Every REST route and socket event that touches a
 * room or a message must go through these helpers.
 *
 * Rules:
 *  - Public room: any authenticated user.
 *  - Private room: the creator, or a user in room.members (added after a
 *    successful password check).
 *  - Room message: same as its room.
 *  - Direct message: only its sender and recipient.
 */
const Room = require('../models/Room');
const { isId, idOf, sameId } = require('./validate');

const ROOM_ACCESS_FIELDS = 'name isPrivate members createdBy';

function hasRoomAccess(room, userId) {
  if (!room) return false;
  if (!room.isPrivate) return true;
  if (sameId(room.createdBy, userId)) return true;
  return (room.members || []).some((m) => sameId(m, userId));
}

/**
 * Loads a room and checks access.
 * @returns {Promise<{ room: object|null, status: 200|400|403|404 }>}
 */
async function loadRoomForUser(roomId, userId, fields = ROOM_ACCESS_FIELDS) {
  if (!isId(roomId)) return { room: null, status: 400 };
  const room = await Room.findById(roomId).select(fields);
  if (!room) return { room: null, status: 404 };
  if (!hasRoomAccess(room, userId)) return { room, status: 403 };
  return { room, status: 200 };
}

function isDMParticipant(message, userId) {
  return sameId(message.sender, userId) || sameId(message.recipient, userId);
}

async function canAccessMessage(message, userId) {
  if (!message) return false;
  if (message.room) {
    const { status } = await loadRoomForUser(idOf(message.room), userId);
    return status === 200;
  }
  return isDMParticipant(message, userId);
}

/** Batch version: drops every message the user may not see (one room query in total). */
async function filterAccessibleMessages(messages, userId) {
  const roomIds = [...new Set(messages.filter((m) => m.room).map((m) => idOf(m.room)))];
  const rooms = roomIds.length
    ? await Room.find({ _id: { $in: roomIds } }).select(ROOM_ACCESS_FIELDS)
    : [];
  const allowedRooms = new Set(rooms.filter((r) => hasRoomAccess(r, userId)).map((r) => String(r._id)));
  return messages.filter((m) =>
    m.room ? allowedRooms.has(idOf(m.room)) : isDMParticipant(m, userId)
  );
}

/** Express middleware for /:id room routes. Attaches req.room. */
const requireRoomAccess = async (req, res, next) => {
  try {
    const { room, status } = await loadRoomForUser(req.params.id, req.user._id);
    if (status === 400) return res.status(400).json({ message: 'Invalid room id' });
    if (status === 404) return res.status(404).json({ message: 'Room not found' });
    if (status === 403) {
      return res.status(403).json({ message: 'This room is private. Enter the room password to join.' });
    }
    req.room = room;
    return next();
  } catch (err) {
    return next(err);
  }
};

/** Shape a room for API responses: no password hash, no member ids, plus the caller's access. */
function serializeRoom(room, userId) {
  const obj = typeof room.toObject === 'function' ? room.toObject() : { ...room };
  const hasAccess = hasRoomAccess(obj, userId);
  const memberCount = (obj.members || []).length;
  delete obj.password;
  delete obj.members;
  delete obj.__v;
  return { ...obj, hasAccess, memberCount };
}

module.exports = {
  hasRoomAccess,
  loadRoomForUser,
  canAccessMessage,
  filterAccessibleMessages,
  requireRoomAccess,
  serializeRoom,
};
