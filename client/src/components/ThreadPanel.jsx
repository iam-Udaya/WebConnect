import { useState, useEffect, useRef } from 'react';
import Avatar from './Avatar';
import Icon from './Icon';
import SidePanel from './SidePanel';
import { formatRelativeTime } from '../utils/time';
import MessageAttachment from './MessageAttachment';
import { formatAndSanitizeMessage, handleFormattedMessageClick } from '../utils/sanitize';
import api from '../api/axios';
import { getSocket } from '../socket';
import { replyTarget } from '../utils/threads';

export default function ThreadPanel({ parentMessage, onClose, onSendFailed, currentUser }) {
  const [replies, setReplies] = useState([]);
  const [replyText, setReplyText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (!parentMessage?._id) return;
    setLoading(true);

    api
      .get(`/rooms/messages/${parentMessage._id}/replies`)
      .then(({ data }) => {
        setReplies(data.replies || []);
      })
      .catch(console.error)
      .finally(() => setLoading(false));

    const socket = getSocket();
    if (!socket) return;

    const handleNewReply = ({ parentMessageId, reply }) => {
      if (parentMessageId === parentMessage._id) {
        setReplies((prev) => (prev.some((r) => r._id === reply._id) ? prev : [...prev, reply]));
      }
    };

    socket.on('message_reply_added', handleNewReply);
    return () => {
      socket.off('message_reply_added', handleNewReply);
    };
  }, [parentMessage]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [replies]);

  const handleSendReply = async (e) => {
    e.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed || sending) return;

    const socket = getSocket();
    const target = replyTarget(parentMessage, currentUser?._id);
    if (!socket || !target) {
      onSendFailed?.('Reply not sent.');
      return;
    }

    setSending(true);
    const event = target.roomId ? 'send_message' : 'send_direct_message';
    // The reply count and the reply itself arrive via `message_reply_added` (no local +1).
    socket.timeout(8000).emit(event, { ...target, content: trimmed, parentMessageId: parentMessage._id }, (err, res) => {
      setSending(false);
      if (err) {
        onSendFailed?.('Reply not sent. Check your connection and try again.');
      } else if (res && res.ok === false) {
        onSendFailed?.(res.error || 'Reply not sent.');
      } else {
        setReplyText('');
      }
    });
  };

  if (!parentMessage) return null;

  const Body = ({ msg, compact }) => (
    <>
      {msg.fileUrl && (
        <div className="mt-gutter-xs">
          <MessageAttachment msg={msg} variant="compact" />
        </div>
      )}
      {msg.content && (
        <div
          onClick={handleFormattedMessageClick}
          className={`wc-message ${compact ? 'text-body-sm' : 'text-body-md'} text-on-surface break-words select-text`}
          dangerouslySetInnerHTML={{ __html: formatAndSanitizeMessage(msg.content, currentUser?.username) }}
        />
      )}
    </>
  );

  return (
    <SidePanel
      title="Thread"
      icon="message-square"
      onClose={onClose}
      footer={
        <form onSubmit={handleSendReply} className="flex items-center gap-gutter-xs p-gutter-xs pl-gutter-sm rounded-md bg-surface-container border border-outline-variant/70 focus-within:border-brand-indigo/70">
          <input
            type="text"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Reply in thread…"
            aria-label="Reply in thread"
            maxLength={1000}
            className="flex-1 min-w-0 bg-transparent px-gutter-xs py-1.5 text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none"
          />
          <button
            type="submit"
            disabled={!replyText.trim() || sending}
            aria-label="Send reply"
            className="inline-flex items-center justify-center w-9 h-8 rounded bg-primary text-on-primary hover:bg-brand-indigo disabled:opacity-40 cursor-pointer"
          >
            <Icon name="send" className="w-4 h-4" />
          </button>
        </form>
      }
    >
      <div className="p-gutter-lg flex flex-col gap-gutter-lg">
        <div className="flex gap-gutter-md">
          <Avatar user={parentMessage.sender} size="lg" />
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-gutter-sm">
              <span className="text-label-lg text-on-surface">{parentMessage.sender?.username}</span>
              <span className="text-label-md text-on-surface-variant tabular-nums">{formatRelativeTime(parentMessage.createdAt)}</span>
            </div>
            <Body msg={parentMessage} />
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <div className="flex-1 h-px bg-outline-variant/60" />
          <span className="text-label-sm uppercase tracking-wider text-on-surface-variant">
            {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
          </span>
          <div className="flex-1 h-px bg-outline-variant/60" />
        </div>

        {loading ? (
          <div className="py-gutter-xl flex justify-center" aria-busy="true">
            <span className="w-5 h-5 border-2 border-brand-indigo border-t-transparent rounded-full animate-spin" />
          </div>
        ) : replies.length === 0 ? (
          <p className="py-gutter-lg text-center text-body-sm text-on-surface-variant">No replies yet. Start the conversation.</p>
        ) : (
          <div className="flex flex-col gap-gutter-md">
            {replies.map((reply) => {
              const isOwn = reply.sender?._id === currentUser?._id;
              return (
                <div key={reply._id} className="flex gap-gutter-sm">
                  <Avatar user={reply.sender} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-gutter-sm">
                      <span className="text-label-md text-on-surface">
                        {reply.sender?.username}
                        {isOwn && <span className="text-on-surface-variant font-normal"> (you)</span>}
                      </span>
                      <span className="text-label-md text-on-surface-variant tabular-nums">{formatRelativeTime(reply.createdAt)}</span>
                    </div>
                    <Body msg={reply} compact />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div ref={bottomRef} />
      </div>
    </SidePanel>
  );
}
