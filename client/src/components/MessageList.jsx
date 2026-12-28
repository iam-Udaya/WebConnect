import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';
import AudioPlayer from './AudioPlayer';
import EmojiPickerPopover from './EmojiPickerPopover';
import { formatAndSanitizeMessage, handleFormattedMessageClick } from '../utils/sanitize';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥', '🎉', '👏'];

export default function MessageList({
  messages,
  loading,
  typingUsers = [],
  onEditMessage,
  onDeleteMessage,
  onReactMessage,
  onOpenThread,
  onPinMessage,
  onStarMessage,
  highlightedMessageId,
}) {
  const { user } = useAuth();
  const bottomRef = useRef(null);

  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [previewImage, setPreviewImage] = useState(null);
  const [emojiPickerMsgId, setEmojiPickerMsgId] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Refresh relative timestamps every 60s
  useEffect(() => {
    const interval = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(interval);
  }, []);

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
    const diffSec = Math.floor((nowTick - date.getTime()) / 1000);

    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;

    const nowDate = new Date(nowTick);
    const isToday = date.toDateString() === nowDate.toDateString();
    if (isToday) {
      const diffHr = Math.floor(diffMin / 60);
      return `${diffHr}h ago`;
    }

    const yesterday = new Date(nowDate);
    yesterday.setDate(nowDate.getDate() - 1);
    const timePart = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (date.toDateString() === yesterday.toDateString()) {
      return `Yesterday, ${timePart}`;
    }

    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timePart}`;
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

  const isAudioFile = (msg) => {
    if (msg.fileType?.startsWith('audio/')) return true;
    const url = msg.fileUrl?.toLowerCase() || '';
    return url.endsWith('.webm') || url.endsWith('.mp3') || url.endsWith('.wav') || url.endsWith('.ogg') || url.endsWith('.m4a');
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
                const isStarred = msg.starredBy?.includes(user?._id);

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
                        {/* Quick Emojis + Full Picker Trigger */}
                        <div className="flex items-center gap-1 relative">
                          {QUICK_EMOJIS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => onReactMessage && onReactMessage(msg._id, emoji)}
                              className="hover:scale-125 transition-transform text-xs p-0.5"
                              title={`React with ${emoji}`}
                            >
                              {emoji}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              setEmojiPickerMsgId((prev) => (prev === msg._id ? null : msg._id))
                            }
                            className="w-5 h-5 rounded-full bg-slate-700/80 hover:bg-indigo-600 text-slate-300 hover:text-white text-xs font-bold flex items-center justify-center transition-colors ml-0.5"
                            title="More emojis"
                            aria-label="Open emoji picker"
                          >
                            +
                          </button>

                          {emojiPickerMsgId === msg._id && (
                            <EmojiPickerPopover
                              alignRight={isOwn}
                              onSelect={(emoji) => onReactMessage && onReactMessage(msg._id, emoji)}
                              onClose={() => setEmojiPickerMsgId(null)}
                            />
                          )}
                        </div>

                        {/* Thread, Star & Pin Buttons */}
                        <div className="flex items-center gap-0.5 border-l border-slate-700 pl-1 ml-1">
                          <button
                            type="button"
                            onClick={() => onOpenThread && onOpenThread(msg)}
                            className="text-slate-400 hover:text-indigo-300 text-xs p-1"
                            title="Reply in thread"
                          >
                            💬
                          </button>
                          {onStarMessage && (
                            <button
                              type="button"
                              onClick={() => onStarMessage(msg._id)}
                              className={`text-xs p-1 transition-colors ${
                                isStarred
                                  ? 'text-amber-400 hover:text-amber-300'
                                  : 'text-slate-400 hover:text-amber-300'
                              }`}
                              title={isStarred ? 'Unstar message' : 'Star message'}
                            >
                              {isStarred ? '★' : '☆'}
                            </button>
                          )}
                          {onPinMessage && (
                            <button
                              type="button"
                              onClick={() => onPinMessage(msg._id)}
                              className={`text-xs p-1 transition-colors ${
                                msg.isPinned
                                  ? 'text-amber-400 hover:text-amber-300'
                                  : 'text-slate-400 hover:text-amber-300'
                              }`}
                              title={msg.isPinned ? 'Unpin message' : 'Pin message'}
                            >
                              📌
                            </button>
                          )}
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
                        } ${msg.isPinned && !isDeleted ? 'ring-1 ring-amber-400/50' : ''}`}
                      >
                        {/* Pinned / Starred Indicators */}
                        {!isDeleted && (msg.isPinned || isStarred) && (
                          <div className="flex items-center gap-2 text-[10px] font-medium">
                            {msg.isPinned && (
                              <span className="text-amber-300 flex items-center gap-0.5">
                                📌 Pinned
                              </span>
                            )}
                            {isStarred && (
                              <span className="text-amber-300 flex items-center gap-0.5">
                                ★ Starred
                              </span>
                            )}
                          </div>
                        )}
                        {/* File Attachment Render */}
                        {msg.fileUrl && !isDeleted && (
                          <div className="mt-1">
                            {isAudioFile(msg) ? (
                              <AudioPlayer src={msg.fileUrl} fileName={msg.fileName} />
                            ) : isImageFile(msg) ? (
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
                        {msg.content && (
                          <div
                            onClick={handleFormattedMessageClick}
                            dangerouslySetInnerHTML={{
                              __html: formatAndSanitizeMessage(msg.content, user?.username),
                            }}
                          />
                        )}

                        {/* Edited badge */}
                        {msg.isEdited && !isDeleted && (
                          <span className="text-[10px] text-slate-400 font-medium">
                            (edited)
                          </span>
                        )}
                      </div>
                    )}

                    {/* Thread Reply Count Pill */}
                    {msg.replyCount > 0 && !isDeleted && (
                      <button
                        type="button"
                        onClick={() => onOpenThread && onOpenThread(msg)}
                        className={`inline-flex items-center gap-1.5 mt-1 px-2.5 py-1 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 text-[11px] font-medium transition-colors w-max ${
                          isOwn ? 'self-end' : 'self-start'
                        }`}
                      >
                        <span>💬</span>
                        <span>
                          {msg.replyCount} {msg.replyCount === 1 ? 'reply' : 'replies'}
                        </span>
                        <span className="text-[10px] text-indigo-400/80 font-bold">View thread →</span>
                      </button>
                    )}

                    {/* Reaction Pill Badges with User List Popover */}
                    {msg.reactions && msg.reactions.length > 0 && !isDeleted && (
                      <div className={`flex flex-wrap gap-1 mt-1 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                        {msg.reactions.map((r, ri) => {
                          const hasReacted = r.users?.some((u) => (u._id || u) === user?._id);
                          const reactorNames = (r.users || [])
                            .map((u) => (typeof u === 'object' && u.username ? u.username : null))
                            .filter(Boolean);

                          return (
                            <div key={ri} className="relative group/reaction">
                              <button
                                type="button"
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

                              {/* Reaction User List Popover */}
                              {reactorNames.length > 0 && (
                                <div
                                  className={`pointer-events-none opacity-0 group-hover/reaction:opacity-100 group-focus-within/reaction:opacity-100 transition-opacity duration-150 absolute bottom-full mb-1.5 ${
                                    isOwn ? 'right-0' : 'left-0'
                                  } z-30 min-w-[140px] max-w-[220px] bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-xl shadow-xl p-2 text-left`}
                                >
                                  <div className="flex items-center gap-1.5 pb-1 mb-1 border-b border-slate-800 text-[11px] font-semibold text-slate-300">
                                    <span>{r.emoji}</span>
                                    <span>Reacted by</span>
                                  </div>
                                  <ul className="space-y-0.5 text-[11px] text-slate-300">
                                    {reactorNames.map((name, ni) => (
                                      <li key={ni} className="truncate">
                                        {name === user?.username ? `${name} (you)` : name}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Timestamp & Read Receipts */}
                    <div
                      className={`flex items-center gap-1 mt-0.5 px-1 ${
                        isOwn ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <span
                        className="text-[10px] text-slate-500"
                        title={new Date(msg.createdAt).toLocaleString()}
                      >
                        {formatTime(msg.createdAt)}
                      </span>

                      {isOwn && !isDeleted && (
                        <div className="flex items-center">
                          {msg.readBy && msg.readBy.length > 0 ? (
                            <span
                              className="text-[11px] text-sky-400 font-bold cursor-help flex items-center"
                              title={`Seen by ${msg.readBy.map((r) => r.user?.username || 'someone').join(', ')}`}
                            >
                              ✓✓
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500" title="Delivered">
                              ✓
                            </span>
                          )}
                        </div>
                      )}
                    </div>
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
