const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      index: true,
    },
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      index: true,
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    parentMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
      index: true,
    },
    replyCount: {
      type: Number,
      default: 0,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    content: {
      type: String,
      trim: true,
      maxlength: [1000, 'Message cannot exceed 1000 characters'],
      default: '',
    },
    // Server-side upload record. When set, fileUrl/fileName/fileType are derived
    // from it and fileUrl is replaced by a short-lived signed URL on serialization.
    upload: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Upload',
      default: null,
    },
    fileUrl: {
      type: String,
      default: '',
    },
    fileName: {
      type: String,
      default: '',
    },
    fileType: {
      type: String,
      default: '',
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    reactions: [
      {
        emoji: { type: String, required: true },
        users: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      },
    ],
    readBy: [
      {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        readAt: { type: Date, default: Date.now },
      },
    ],
    isPinned: {
      type: Boolean,
      default: false,
      index: true,
    },
    pinnedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    pinnedAt: {
      type: Date,
      default: null,
    },
    starredBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        index: true,
      },
    ],
  },
  { timestamps: true }
);

messageSchema.index({ content: 'text' });
// History pages: newest-first per room / conversation, top-level messages only.
messageSchema.index({ room: 1, parentMessage: 1, _id: -1 });
messageSchema.index({ conversation: 1, parentMessage: 1, _id: -1 });

/**
 * Every time a message leaves the server (res.json or a socket emit), attachments get
 * a fresh short-lived signed URL. The stored fileUrl is never exposed for uploads.
 */
function presentAttachment(doc, ret) {
  // Who bookmarked a message is private; viewers get their own `starred` flag
  // from utils/present.js instead.
  delete ret.starredBy;
  if (ret.isDeleted) {
    ret.fileUrl = '';
    ret.fileName = '';
    ret.fileType = '';
    ret.upload = null;
  } else if (ret.upload) {
    // Lazy require: avoids a model <-> utils load-order cycle.
    const { signFileUrl } = require('../utils/files');
    const uploadId = ret.upload._id || ret.upload;
    ret.upload = String(uploadId);
    ret.fileUrl = signFileUrl(uploadId);
  }
  return ret;
}

messageSchema.set('toJSON', { transform: presentAttachment });

module.exports = mongoose.model('Message', messageSchema);
