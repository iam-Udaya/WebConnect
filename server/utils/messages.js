/**
 * Message lifecycle helpers shared by REST controllers and socket handlers.
 */
const Upload = require('../models/Upload');
const Message = require('../models/Message');
const { getStorage } = require('./storage');

/** Marks uploads deleted (record kept for quota accounting) and removes their files. */
async function destroyUploads(uploadIds) {
  const ids = uploadIds.filter(Boolean);
  if (!ids.length) return;
  const uploads = await Upload.find({ _id: { $in: ids }, deletedAt: null }).select('storedName');
  await Upload.updateMany({ _id: { $in: uploads.map((u) => u._id) } }, { $set: { deletedAt: new Date() } });
  await Promise.all(uploads.map((u) => getStorage().remove(u.storedName)));
}

/** Soft-deletes a message: tombstone text, and its attachment is really deleted. */
async function softDeleteMessage(message) {
  const uploadId = message.upload;
  message.isDeleted = true;
  message.content = 'This message was deleted';
  message.upload = null;
  message.fileUrl = '';
  message.fileName = '';
  message.fileType = '';
  message.reactions = [];
  message.isPinned = false;
  message.pinnedBy = null;
  message.pinnedAt = null;
  await message.save();
  if (uploadId) await destroyUploads([uploadId]);
}

/** Deletes every message of a room together with their attachment files. */
async function deleteRoomMessages(roomId) {
  const withFiles = await Message.find({ room: roomId, upload: { $ne: null } }).select('upload');
  await destroyUploads(withFiles.map((m) => m.upload));
  await Message.deleteMany({ room: roomId });
}

module.exports = { destroyUploads, softDeleteMessage, deleteRoomMessages };
