const Conversation = require('../models/Conversation');
const Message = require('../models/Message');

/**
 * Returns THE conversation between two users, creating it atomically if needed.
 * Callers must already have checked that both ids are real, distinct users.
 */
async function getOrCreateConversation(userA, userB) {
  const participantsKey = Conversation.keyFor(userA, userB);
  const filter = { participantsKey };
  const update = { $setOnInsert: { participants: [userA, userB], participantsKey } };
  try {
    return await Conversation.findOneAndUpdate(filter, update, { upsert: true, returnDocument: 'after' });
  } catch (err) {
    // Two upserts raced; the unique index let exactly one insert win.
    if (err && err.code === 11000) return Conversation.findOne(filter);
    throw err;
  }
}

/**
 * Gives legacy conversations their participantsKey. Duplicate conversations for the
 * same pair (created by the old find-then-create race) are merged into one.
 * Idempotent; safe on every startup.
 */
async function migrateConversationKeys() {
  const legacy = await Conversation.find({ participantsKey: { $exists: false } }).select('participants lastMessage');
  let keyed = 0;
  let merged = 0;
  for (const conv of legacy) {
    const ids = [...new Set((conv.participants || []).map(String))];
    if (ids.length !== 2) continue; // self-conversations / malformed: left unkeyed and unused
    const participantsKey = Conversation.keyFor(ids[0], ids[1]);
    try {
      await Conversation.updateOne({ _id: conv._id }, { $set: { participantsKey } });
      keyed += 1;
    } catch (err) {
      if (!err || err.code !== 11000) throw err;
      const canonical = await Conversation.findOne({ participantsKey });
      if (!canonical) continue;
      await Message.updateMany({ conversation: conv._id }, { $set: { conversation: canonical._id } });
      const latest = await Message.findOne({ conversation: canonical._id }).sort({ _id: -1 }).select('_id');
      await Conversation.updateOne({ _id: canonical._id }, { $set: { lastMessage: latest ? latest._id : null } });
      await Conversation.deleteOne({ _id: conv._id });
      merged += 1;
    }
  }
  if (keyed || merged) console.log(`🔧 Conversations: keyed ${keyed}, merged ${merged} duplicate(s)`);
}

module.exports = { getOrCreateConversation, migrateConversationKeys };
