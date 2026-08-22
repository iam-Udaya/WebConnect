import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥', '🎉', '👏'];

export default function MessageList({
  messages,
  loading,
  typingUsers = [],
  onEditMessage,
  onDeleteMessage,
  onReactMessage,
  highlightedMessageId,
}) {
  const { user } = useAuth();
  const bottomRef = useRef(null);

  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [previewImage, setPreviewImage] = useState(null);

  // Auto-scroll on new messages or typing changes
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typingUsers]);

  // Scroll to highlighted message (from search)
  useEffect(() => {
    if (!highlightedMessageId) return;
    const el = document.getElementById(`msg-${highlightedMessageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedMessageId]);

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const startEditing = (msg) => {
    setEditingId(msg._id);
    setEditText(msg.content);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditText('');
  };

  const handleSaveEdit = (msgId) => {
    if (!editText.trim()) return;
    if (onEditMessage) onEditMessage(msgId, editText.trim());
    setEditingId(null);
    setEditText('');
  };

  const isImageFile = (msg) => {
    if (msg.fileType?.startsWith('image/')) return true;
    const url = msg.fileUrl?.toLowerCase() || '';
    return url.endsWith('.png') || url.endsWith('.jpg') || url.endsWith('.jpeg') || url.endsWith('.webp') || url.endsWith('.gif');
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-slate-500 text-sm">Loading chat messages...</p>
        </div>
      </div>
    );
  }

  if (messages.length === 0 && typingUsers.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center p-6 bg-slate-800/40 rounded-2xl border border-slate-700/40 max-w-sm">
          <div className="text-4xl mb-3">💬</div>
          <p className="text-slate-300 font-semibold text-base">No messages yet</p>
          <p className="text-slate-500 text-xs mt-1">
            Be the first to say hello and start the conversation!
          </p>
        </div>
      </div>
    );
  }

  // Group consecutive messages by same sender
  const groupedMessages = messages.reduce((acc, msg, idx) => {
    const prev = messages[idx - 1];
    const isSameSender = prev && prev.sender._id === msg.sender._id;
    if (isSameSender) {
      acc[acc.length - 1].msgs.push(msg);
    } else {
      acc.push({ sender: msg.sender, msgs: [msg] });
    }
    return acc;
  }, []);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent relative">
      {/* Image Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-50 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <img
              src={previewImage}
              alt="Preview"
              className="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain"
            />
            <button
              onClick={() => setPreviewImage(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-800 border border-slate-700 text-white font-bold text-sm flex items-center justify-center shadow-lg hover:bg-slate-700"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {groupedMessages.map((group, gi) => {
        const isOwn = group.sender._id === user?._id;

        return (
          <div key={gi} className={`flex gap-3 ${isOwn ? 'flex-row-reverse' : ''}`}>
            {/* User Avatar */}
            {!isOwn && (
              <Avatar user={group.sender} size="md" className="mt-1 shadow-md shadow-indigo-950" />
            )}

            <div className={`flex flex-col gap-1.5 max-w-[75%] ${isOwn ? 'items-end' : 'items-start'}`}>
              {!isOwn && (
                <span className="text-xs text-slate-400 font-medium px-1">
                  {group.sender.username}
                </span>
              )}

              {group.msgs.map((msg) => {
                const isEditing = editingId === msg._id;
                const isDeleted = msg.isDeleted;
                const isHighlighted = msg._id === highlightedMessageId;

                return (
                  <div
                    key={msg._id}
                    id={`msg-${msg._id}`}
                    className={`group relative flex flex-col transition-all duration-500 rounded-xl ${
                      isHighlighted ? 'ring-2 ring-amber-400/60 bg-amber-400/5 animate-pulse' : ''
                    }`}
                  >
                    {!isDeleted && !isEditing && (
                      <div
                        className={`absolute -top-4 ${
                          isOwn ? 'right-0' : 'left-0'
                        } opacity-0 group-hover:opacity-100 transition-all duration-200 z-10 flex items-center gap-1 bg-slate-800 border border-slate-700 px-2 py-1 rounded-full shadow-lg`}
                      >
                        {/* Quick Emojis */}
                        <div className="flex items-center gap-1">
                          {QUICK_EMOJIS.map((emoji) => (
                            <button
                              key={emoji}
                              onClick={() => onReactMessage && onReactMessage(msg._id, emoji)}
                              className="hover:scale-125 transition-transform text-xs p-0.5"
                              title={`React with ${emoji}`}
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>

                        {/* Edit/Delete options for own messages */}
                        {isOwn && (
                          <div className="flex items-center gap-1 pl-1 border-l border-slate-700 ml-1">
                            <button
                              onClick={() => startEditing(msg)}
                              className="text-slate-400 hover:text-indigo-400 text-xs p-1"
                              title="Edit message"
                            >
                              ✏️
                            </button>
                            <button
                              onClick={() => onDeleteMessage && onDeleteMessage(msg._id)}
                              className="text-slate-400 hover:text-red-400 text-xs p-1"
                              title="Delete message"
                            >
                              🗑️
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Message Bubble or Edit Input */}
                    {isEditing ? (
                      <div className="flex flex-col gap-2 p-2 bg-slate-800 rounded-xl border border-indigo-500/50 min-w-[240px]">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          rows={2}
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={cancelEditing}
                            className="px-2.5 py-1 bg-slate-700 hover:bg-slate-600 text-xs text-slate-300 rounded-md"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={() => handleSaveEdit(msg._id)}
                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-xs text-white rounded-md font-medium"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words shadow-md flex flex-col gap-2 ${
                          isDeleted
                            ? 'bg-slate-800/40 border border-slate-700/50 text-slate-500 italic'
                            : isOwn
                            ? 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white rounded-tr-sm'
                            : 'bg-slate-800 border border-slate-700/70 text-slate-200 rounded-tl-sm'
                        }`}
                      >
                        {/* File Attachment Render */}
                        {msg.fileUrl && !isDeleted && (
                          <div className="mt-1">
                            {isImageFile(msg) ? (
                              <img
                                src={msg.fileUrl}
                                alt={msg.fileName || 'Attached image'}
                                onClick={() => setPreviewImage(msg.fileUrl)}
                                className="max-w-[280px] max-h-[220px] rounded-xl object-cover cursor-pointer hover:opacity-90 transition-opacity border border-black/20"
                              />
                            ) : (
                              <a
                                href={msg.fileUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center gap-3 p-2.5 bg-slate-900/60 border border-slate-700/60 rounded-xl hover:bg-slate-900 transition-colors"
                              >
                                <span className="text-xl">📄</span>
                                <div className="min-w-0 flex-1">
                                  <p className="font-semibold text-xs text-white truncate">
                                    {msg.fileName || 'Download Attachment'}
                                  </p>
                                  <span className="text-[10px] text-slate-400">Click to open/download</span>
                                </div>
                                <span className="text-xs text-indigo-400 font-bold">↓</span>
                              </a>
                            )}
                          </div>
                        )}

                        {/* Text Content */}
                        {msg.content && <div>{msg.content}</div>}

                        {/* Edited badge */}
                        {msg.isEdited && !isDeleted && (
                          <span className="text-[10px] text-slate-400 font-medium">
                            (edited)
                          </span>
                        )}
                      </div>
                    )}

                    {/* Reaction Pill Badges */}
                    {msg.reactions && msg.reactions.length > 0 && !isDeleted && (
                      <div className={`flex flex-wrap gap-1 mt-1 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                        {msg.reactions.map((r, ri) => {
                          const hasReacted = r.users?.includes(user?._id);
                          return (
                            <button
                              key={ri}
                              onClick={() => onReactMessage && onReactMessage(msg._id, r.emoji)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs transition-all ${
                                hasReacted
                                  ? 'bg-indigo-600/30 border border-indigo-500/60 text-indigo-300'
                                  : 'bg-slate-800/80 border border-slate-700 text-slate-400 hover:bg-slate-700/50'
                              }`}
                            >
                              <span>{r.emoji}</span>
                              <span className="text-[11px] font-semibold">{r.users?.length || 0}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Timestamp */}
                    <span
                      className={`text-[10px] text-slate-500 mt-0.5 px-1 opacity-0 group-hover:opacity-100 transition-opacity ${
                        isOwn ? 'text-right' : 'text-left'
                      }`}
                    >
                      {formatTime(msg.createdAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Typing Indicator Bar */}
      {typingUsers.length > 0 && (
        <div className="flex items-center gap-2 px-2 py-1 text-xs text-indigo-400 italic animate-pulse">
          <div className="flex gap-1 items-center">
            <span className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
            <span className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
            <span className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
          </div>
          <span>
            {typingUsers.length === 1
              ? `${typingUsers[0].username} is typing...`
              : `${typingUsers.map((u) => u.username).join(', ')} are typing...`}
          </span>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
