import { useState, useEffect, useRef } from 'react';
import Avatar from './Avatar';
import AudioPlayer from './AudioPlayer';
import { formatAndSanitizeMessage, handleFormattedMessageClick } from '../utils/sanitize';
import api from '../api/axios';
import { getSocket } from '../socket';

export default function ThreadPanel({ parentMessage, onClose, onReplySent, currentUser }) {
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
        setReplies((prev) => [...prev, reply]);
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

    setSending(true);
    const socket = getSocket();

    if (socket) {
      if (parentMessage.room) {
        socket.emit('send_message', {
          roomId: parentMessage.room,
          content: trimmed,
          parentMessageId: parentMessage._id,
        });
      } else if (parentMessage.recipient) {
        socket.emit('send_direct_message', {
          recipientId: parentMessage.recipient._id || parentMessage.recipient,
          content: trimmed,
          parentMessageId: parentMessage._id,
        });
      }
    }

    if (onReplySent) onReplySent(parentMessage._id);
    setReplyText('');
    setSending(false);
  };

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const isAudioFile = (msg) => {
    if (msg.fileType?.startsWith('audio/')) return true;
    const url = msg.fileUrl?.toLowerCase() || '';
    return url.endsWith('.webm') || url.endsWith('.mp3') || url.endsWith('.wav');
  };

  if (!parentMessage) return null;

  return (
    <div className="w-80 md:w-96 bg-slate-900 border-l border-slate-800 flex flex-col h-full z-30 select-none shadow-2xl">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-900/90 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <span className="text-indigo-400 font-bold">💬</span>
          <h3 className="text-white font-semibold text-sm">Thread</h3>
        </div>
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-white text-xs px-2 py-1 rounded-lg hover:bg-slate-800 transition-colors"
          title="Close thread"
        >
          ✕
        </button>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Original Parent Message */}
        <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/60 flex flex-col gap-2">
          <div className="flex items-center gap-2.5">
            <Avatar user={parentMessage.sender} size="sm" />
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-200">
                {parentMessage.sender?.username}
              </span>
              <span className="text-[10px] text-slate-500">
                {formatTime(parentMessage.createdAt)}
              </span>
            </div>
          </div>

          {parentMessage.fileUrl && (
            <div className="mt-1">
              {isAudioFile(parentMessage) ? (
                <AudioPlayer src={parentMessage.fileUrl} fileName={parentMessage.fileName} />
              ) : (
                <img
                  src={parentMessage.fileUrl}
                  alt="Attachment"
                  className="max-h-40 rounded-lg object-cover border border-black/20"
                />
              )}
            </div>
          )}

          {parentMessage.content && (
            <div
              onClick={handleFormattedMessageClick}
              className="text-xs text-slate-300 leading-relaxed break-words"
              dangerouslySetInnerHTML={{
                __html: formatAndSanitizeMessage(parentMessage.content, currentUser?.username),
              }}
            />
          )}
        </div>

        {/* Divider */}
        <div className="flex items-center gap-2">
          <div className="flex-1 h-px bg-slate-800" />
          <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
            {replies.length} {replies.length === 1 ? 'Reply' : 'Replies'}
          </span>
          <div className="flex-1 h-px bg-slate-800" />
        </div>

        {/* Thread Replies List */}
        {loading ? (
          <div className="py-8 flex justify-center">
            <div className="w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : replies.length === 0 ? (
          <div className="py-6 text-center text-slate-500 text-xs italic">
            No replies yet. Start the conversation!
          </div>
        ) : (
          <div className="space-y-3">
            {replies.map((reply) => {
              const isOwn = reply.sender?._id === currentUser?._id;
              return (
                <div key={reply._id} className="flex gap-2.5 items-start">
                  <Avatar user={reply.sender} size="xs" className="mt-0.5" />
                  <div className="flex-1 min-w-0 bg-slate-800/60 rounded-xl p-2.5 border border-slate-700/40">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold text-indigo-300">
                        {reply.sender?.username} {isOwn && <span className="text-[9px] text-slate-500">(you)</span>}
                      </span>
                      <span className="text-[10px] text-slate-500">{formatTime(reply.createdAt)}</span>
                    </div>
                    <div
                      onClick={handleFormattedMessageClick}
                      className="text-xs text-slate-200 leading-relaxed break-words"
                      dangerouslySetInnerHTML={{
                        __html: formatAndSanitizeMessage(reply.content, currentUser?.username),
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Reply Input Bar */}
      <form onSubmit={handleSendReply} className="p-3 border-t border-slate-800 bg-slate-900/90 flex gap-2">
        <input
          type="text"
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          placeholder="Reply in thread..."
          maxLength={1000}
          className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={!replyText.trim() || sending}
          className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold rounded-xl transition-all shadow-md shadow-indigo-600/30"
        >
          Send
        </button>
      </form>
    </div>
  );
}
