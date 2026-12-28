const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, 'Username is required'],
      unique: true,
      trim: true,
      minlength: [3, 'Username must be at least 3 characters'],
    },
    // Lowercased copy for exact, case-insensitive lookups and uniqueness
    // (replaces user-controlled RegExp queries). Kept in sync by the hook below.
    usernameLower: {
      type: String,
      unique: true,
      sparse: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters'],
    },
    avatar: {
      type: String,
      default: '',
    },
    // Bumped to invalidate every outstanding access token (logout everywhere,
    // and any future password change or reset).
    tokenVersion: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

userSchema.pre('validate', function () {
  if (this.username) this.usernameLower = this.username.toLowerCase();
});

// Hash password before saving
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password method
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model('User', userSchema);

/**
 * One-time backfill for accounts created before `usernameLower` existed.
 * Safe to run on every startup; it only touches documents missing the field.
 */
User.backfillUsernameLower = async function () {
  const legacy = await User.find({ usernameLower: { $exists: false } }).select('username');
  for (const u of legacy) {
    try {
      await User.updateOne({ _id: u._id }, { $set: { usernameLower: u.username.toLowerCase() } });
    } catch (err) {
      // Two legacy accounts differing only by case: leave this one on email-only login.
      console.warn(`⚠️ Could not backfill usernameLower for "${u.username}" (${u._id}): ${err.message}`);
    }
  }
  if (legacy.length) console.log(`🔧 Backfilled usernameLower for ${legacy.length} user(s)`);
};

module.exports = User;
