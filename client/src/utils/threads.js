const idOf = (v) => (v && typeof v === 'object' ? v._id : v) || null;

/**
 * Where a reply to `parent` must go. Rooms: the parent's room. DMs: the OTHER
 * participant, i.e. the recipient if I wrote the parent, otherwise its sender.
 * (History payloads carry `recipient`; older live payloads only `recipientId`.)
 */
export function replyTarget(parent, myId) {
  if (!parent) return null;
  const roomId = idOf(parent.room);
  if (roomId) return { roomId };
  const senderId = idOf(parent.sender);
  const recipientId = idOf(parent.recipient) || idOf(parent.recipientId);
  const other = senderId === myId ? recipientId : senderId;
  return other && other !== myId ? { recipientId: other } : null;
}
