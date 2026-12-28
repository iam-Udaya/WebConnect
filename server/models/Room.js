const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const roomSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Room name is required'],
      unique: true,
      trim: true,
      minlength: [2, 'Room name must be at least 2 characters'],
      maxlength: [30, 'Room name cannot exceed 30 characters'],
    },
    // Lowercased copy: "General" and "general" cannot coexist (impersonation).
    nameLower: {
      type: String,
      unique: true,
      sparse: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: [100, 'Description cannot exceed 100 characters'],
      default: '',
    },
    isPrivate: {
      type: Boolean,
      default: false,
    },
    password: {
      type: String,
      select: false,
    },
    inviteCode: {
      type: String,
      unique: true,
      sparse: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Users granted access. For private rooms this is the authorization list
    // (filled by a successful password check); for public rooms it records who joined.
    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        index: true,
      },
    ],
  },
  { timestamps: true }
);

roomSchema.pre('validate', function () {
  if (this.name) this.nameLower = this.name.trim().toLowerCase();
});

// Hash room password if private
roomSchema.pre('save', async function () {
  if (!this.isModified('password') || !this.password) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare room password
roomSchema.methods.matchPassword = async function (enteredPassword) {
  // Fail closed: a private room without a stored hash must never accept a password.
  if (!this.password || typeof enteredPassword !== 'string') return false;
  return await bcrypt.compare(enteredPassword, this.password);
};

const Room = mongoose.model('Room', roomSchema);

/** One-time backfill for rooms created before `nameLower` existed. Safe on every startup. */
Room.backfillNameLower = async function () {
  const legacy = await Room.find({ nameLower: { $exists: false } }).select('name');
  for (const r of legacy) {
    try {
      await Room.updateOne({ _id: r._id }, { $set: { nameLower: r.name.trim().toLowerCase() } });
    } catch (err) {
      // Two legacy rooms differing only by case: keep both, but flag it for the operator.
      console.warn(`⚠️ Room "${r.name}" (${r._id}) duplicates another name by case: ${err.message}`);
    }
  }
  if (legacy.length) console.log(`🔧 Backfilled nameLower for ${legacy.length} room(s)`);
};

module.exports = Room;
