const { sameId } = require('./validate');

const MAX_REACTION_GROUPS = 50;

/**
 * Shared toggle logic for REST and socket reactions.
 * @returns {string|null} an error message, or null on success
 */
function toggleReaction(message, userId, emoji) {
  if (message.isDeleted) return 'Cannot react to a deleted message';
  const group = message.reactions.find((r) => r.emoji === emoji);

  if (group) {
    const idx = group.users.findIndex((u) => sameId(u, userId));
    if (idx > -1) {
      group.users.splice(idx, 1);
      if (group.users.length === 0) {
        message.reactions = message.reactions.filter((r) => r.emoji !== emoji);
      }
    } else {
      group.users.push(userId);
    }
  } else {
    if (message.reactions.length >= MAX_REACTION_GROUPS) return 'Too many different reactions on this message';
    message.reactions.push({ emoji, users: [userId] });
  }
  return null;
}

module.exports = { toggleReaction, MAX_REACTION_GROUPS };
