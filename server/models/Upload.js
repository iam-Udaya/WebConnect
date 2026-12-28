const mongoose = require('mongoose');

/**
 * Server-side record of every uploaded file. Clients reference uploads by id;
 * file URL, name and type always come from this record, never from the client.
 *
 * Deleted uploads keep their record (with deletedAt) for 24h so that
 * deleting and re-uploading cannot bypass the daily quota.
 */
const uploadSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['attachment', 'avatar'], required: true },
    storedName: { type: String, required: true, unique: true },
    originalName: { type: String, default: '', maxlength: 255 },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    // Set when the attachment is sent in a message; one upload belongs to one message.
    message: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null, index: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

uploadSchema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.model('Upload', uploadSchema);
