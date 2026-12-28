const Message = require('../models/Message');
const User = require('../models/User');
const { serverError } = require('../utils/http');
const { isId, sameId } = require('../utils/validate');
const { getOrCreateConversation } = require('../utils/conversations');
const { parsePage, loadHistoryPage, presentMessages } = require('../utils/present');

const POPULATE = [
  { path: 'sender', select: 'username avatar' },
  { path: 'readBy.user', select: 'username avatar' },
  { path: 'reactions.users', select: 'username avatar' },
];

// @desc  Get or create DM conversation and fetch a page of messages (newest page first)
// @route GET /api/conversations/:recipientId/messages?before=<messageId>&limit=<n>
// Only ever returns the conversation between the caller and recipientId.
const getDMMessages = async (req, res) => {
  try {
    const { recipientId } = req.params;
    const userId = req.user._id;

    if (!isId(recipientId) || sameId(recipientId, userId)) {
      return res.status(400).json({ message: 'Invalid recipient' });
    }
    const page = parsePage(req.query);
    if (page.error) return res.status(400).json({ message: page.error });
    if (!(await User.exists({ _id: recipientId }))) {
      return res.status(404).json({ message: 'User not found' });
    }

    const conversation = await getOrCreateConversation(userId, recipientId);
    const messages = await loadHistoryPage(Message, { conversation: conversation._id }, page, POPULATE);

    res.json({
      conversationId: conversation._id,
      messages: presentMessages(messages, userId),
      hasMore: messages.length === page.limit,
    });
  } catch (error) {
    return serverError(res, error);
  }
};

module.exports = { getDMMessages };
