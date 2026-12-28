const Conversation = require('../models/Conversation');
const Message = require('../models/Message');

// @desc  Get or create DM conversation and fetch messages
// @route GET /api/conversations/:recipientId/messages
const getDMMessages = async (req, res) => {
  try {
    const { recipientId } = req.params;
    const userId = req.user._id;

    // Find existing conversation between user and recipient
    let conversation = await Conversation.findOne({
      participants: { $all: [userId, recipientId] },
    });

    if (!conversation) {
      conversation = await Conversation.create({
        participants: [userId, recipientId],
      });
    }

    const messages = await Message.find({ conversation: conversation._id })
      .populate('sender', 'username avatar')
      .populate('readBy.user', 'username avatar')
      .populate('reactions.users', 'username avatar')
      .sort({ createdAt: 1 })
      .limit(100);

    res.json({ conversationId: conversation._id, messages });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = { getDMMessages };
