const mongoose = require('mongoose');

/**
 * One login (device/browser). The refresh cookie carries this session's id plus a
 * secret; only the SHA-256 of the current secret is stored. Rotating the secret on
 * every refresh lets a reused (stolen) old token be detected.
 */
const sessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true },
    // The previous secret stays valid for a few seconds after rotation, so two tabs
    // refreshing at the same moment are not mistaken for token theft.
    prevTokenHash: { type: String, default: null },
    rotatedAt: { type: Date, default: null },
    // Hashes of the last few secrets this session issued and then rotated away. Only a
    // secret from this list counts as replay (theft); an unknown secret is just invalid.
    retiredHashes: { type: [String], default: [] },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    userAgent: { type: String, default: '' },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// MongoDB deletes sessions automatically once they expire.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Session', sessionSchema);
