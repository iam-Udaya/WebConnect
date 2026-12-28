import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';
import Icon from './Icon';
import MessageAttachment from './MessageAttachment';
import EmojiPickerPopover from './EmojiPickerPopover';
import { formatAndSanitizeMessage, handleFormattedMessageClick } from '../utils/sanitize';
import { formatRelativeTime } from '../utils/time';

const QUICK_EMOJIS = ['👍', '❤️', '😂'];

const toolBtn = 'inline-flex items-center justify-center w-7 h-7 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-high transition-colors duration-state-change cursor-pointer';

function ReadReceipt({ msg }) {
  const seen = msg.readBy && msg.readBy.length > 0;
  return seen ? (
    <span className="text-sky-receipt inline-flex" title={`Seen by ${msg.readBy.map((r) => r.user?.username || 'someone').join(', ')}`}>
      <Icon name="check-check" className="w-3.5 h-3.5" />
      <span className="sr-only">Seen</span>
    </span>
  ) : (
    <span className="text-on-surface-variant inline-flex" title="Delivered">
      <Icon name="check" className="w-3.5 h-3.5" />
      <span className="sr-only">Delivered</span>
    </span>
  );
}

export default function MessageList({
  messages,
  loading,
  onEditMessage,
  onDeleteMessage,
  onReactMessage,
  onOpenThread,
  onPinMessage,
  onStarMessage,
  highlightedMessageId,
  hasMore = false,
  loadingOlder = false,
  onLoadOlder,
}) {
  const { user } = useAuth();
  const bottomRef = useRef(null);
  const containerRef = useRef(null);
  const firstIdRef = useRef(null);
  const lastIdRef = useRef(null);
  const prevHeightRef = useRef(0);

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

  // Scroll management:
  //  - a new message at the bottom -> scroll to it;
  //  - an older page prepended at the top -> keep the reader's place;
  //  - edits/reactions (same first & last message) -> do not move.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const firstId = messages[0]?._id;
    const lastId = messages[messages.length - 1]?._id;
    if (firstIdRef.current && firstId !== firstIdRef.current && lastId === lastIdRef.current) {
      el.scrollTop += el.scrollHeight - prevHeightRef.current;
    } else if (lastId !== lastIdRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: lastIdRef.current ? 'smooth' : 'auto' });
    }
    firstIdRef.current = firstId;
    lastIdRef.current = lastId;
    prevHeightRef.current = el.scrollHeight;
  }, [messages]);

  // Scroll to highlighted message (from search, pins or starred)
  useEffect(() => {
    if (!highlightedMessageId) return;
    document.getElementById(`msg-${highlightedMessageId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlightedMessageId]);

  // Image preview closes on Escape
  useEffect(() => {
    if (!previewImage) return undefined;
    const onKey = (e) => e.key === 'Escape' && setPreviewImage(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [previewImage]);

  const formatTime = (dateString) => formatRelativeTime(dateString, nowTick);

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
    cancelEditing();
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col gap-gutter-lg px-gutter-xl py-gutter-lg" aria-busy="true" aria-label="Loading messages">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-gutter-md animate-pulse">
            <div className="w-9 h-9 rounded-full bg-surface-container" />
            <div className="flex-1 flex flex-col gap-2 pt-1">
              <div className="h-3 w-40 rounded bg-surface-container" />
              <div className={`h-3 rounded bg-surface-container ${i === 1 ? 'w-2/3' : 'w-1/2'}`} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-gutter-xl">
        <div className="text-center flex flex-col items-center gap-gutter-sm max-w-sm">
          <div className="w-12 h-12 rounded-md bg-surface-container text-on-surface-variant flex items-center justify-center">
            <Icon name="message-square" className="w-6 h-6" />
          </div>
          <p className="text-title-md text-on-surface">No messages yet</p>
          <p className="text-body-sm text-on-surface-variant">Be the first to say hello and start the conversation.</p>
        </div>
      </div>
    );
  }

  // Group consecutive messages by the same sender (within 5 minutes).
  const groupedMessages = messages.reduce((acc, msg, idx) => {
    const prev = messages[idx - 1];
    const sameSender = prev && prev.sender._id === msg.sender._id;
    const close = prev && new Date(msg.createdAt) - new Date(prev.createdAt) < 5 * 60 * 1000;
    if (sameSender && close) acc[acc.length - 1].msgs.push(msg);
    else acc.push({ sender: msg.sender, msgs: [msg] });
    return acc;
  }, []);

  return (
    <div ref={containerRef} className="flex-1 overflow-y-auto py-gutter-lg relative" role="log" aria-label="Messages" aria-live="polite">
      {hasMore && onLoadOlder && (
        <div className="flex justify-center pb-gutter-md">
          <button
            type="button"
            onClick={onLoadOlder}
            disabled={loadingOlder}
            className="px-gutter-md py-1 rounded-full text-label-md text-on-surface-variant bg-surface-container border border-outline-variant/70 hover:text-on-surface hover:bg-surface-high disabled:opacity-50 transition-colors cursor-pointer"
          >
            {loadingOlder ? 'Loading…' : 'Load older messages'}
          </button>
        </div>
      )}

      {previewImage && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-gutter-lg animate-surface-enter" onClick={() => setPreviewImage(null)} role="dialog" aria-label="Image preview">
          <div className="relative max-w-4xl max-h-[90vh]">
            <img src={previewImage} alt="Preview" className="max-w-full max-h-[85vh] rounded-md shadow-2xl object-contain" />
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              aria-label="Close preview"
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-surface-container border border-outline-variant text-on-surface flex items-center justify-center shadow-lg hover:bg-surface-high cursor-pointer"
            >
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {groupedMessages.map((group, gi) => {
        const isOwn = group.sender._id === user?._id;
        return (
          <section key={gi} className="flex flex-col" aria-label={`Messages from ${group.sender.username}`}>
            {group.msgs.map((msg, mi) => {
              const first = mi === 0;
              const isEditing = editingId === msg._id;
              const isDeleted = msg.isDeleted;
              const isHighlighted = msg._id === highlightedMessageId;
              const isStarred = Boolean(msg.starred);

              return (
                <div
                  key={msg._id}
                  id={`msg-${msg._id}`}
                  className={`group relative flex gap-gutter-md px-gutter-xl ${first ? 'pt-gutter-sm' : 'pt-0.5'} pb-0.5 transition-colors duration-state-change ${
                    isHighlighted ? 'bg-warning/10 ring-1 ring-inset ring-warning/40' : 'hover:bg-surface-container/40'
                  }`}
                >
                  {/* Gutter: avatar on the first message, hover time on the rest */}
                  <div className="w-9 shrink-0 flex justify-center">
                    {first ? (
                      <Avatar user={group.sender} size="lg" className="mt-0.5" />
                    ) : (
                      <span className="opacity-0 group-hover:opacity-100 text-[10px] leading-5 text-on-surface-variant tabular-nums" title={new Date(msg.createdAt).toLocaleString()}>
                        {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 max-w-3xl">
                    {first && (
                      <div className="flex items-baseline gap-gutter-sm flex-wrap">
                        <span className="text-label-lg text-on-surface">
                          {group.sender.username}
                          {isOwn && <span className="text-on-surface-variant font-normal"> (you)</span>}
                        </span>
                        <span className="text-label-md text-on-surface-variant tabular-nums" title={new Date(msg.createdAt).toLocaleString()}>
                          {formatTime(msg.createdAt)}
                        </span>
                        {msg.isEdited && !isDeleted && <span className="text-label-md text-on-surface-variant">(edited)</span>}
                        {isOwn && !isDeleted && <ReadReceipt msg={msg} />}
                      </div>
                    )}

                    {!isDeleted && (msg.isPinned || isStarred) && (
                      <div className="flex items-center gap-gutter-sm text-label-sm text-warning mt-0.5">
                        {msg.isPinned && (
                          <span className="inline-flex items-center gap-1">
                            <Icon name="pin" className="w-3 h-3" /> Pinned
                          </span>
                        )}
                        {isStarred && (
                          <span className="inline-flex items-center gap-1">
                            <Icon name="star" className="w-3 h-3" filled /> Starred
                          </span>
                        )}
                      </div>
                    )}

                    {isEditing ? (
                      <div className="mt-gutter-xs p-gutter-sm rounded-md bg-surface-container border border-brand-indigo/60 flex flex-col gap-gutter-sm">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              handleSaveEdit(msg._id);
                            } else if (e.key === 'Escape') cancelEditing();
                          }}
                          aria-label="Edit message"
                          autoFocus
                          rows={Math.min(6, Math.max(1, editText.split('\n').length))}
                          className="w-full px-gutter-sm py-1.5 rounded bg-surface-lowest border border-outline-variant text-body-md text-on-surface resize-none focus:outline-none focus:border-brand-indigo"
                        />
                        <div className="flex items-center justify-between gap-gutter-sm">
                          <span className="text-label-md text-on-surface-variant hidden sm:inline">Enter to save · Esc to cancel</span>
                          <div className="flex gap-gutter-sm ml-auto">
                            <button type="button" onClick={cancelEditing} className="px-gutter-md py-1 rounded text-label-md text-on-surface-variant hover:text-on-surface hover:bg-surface-high cursor-pointer">
                              Cancel
                            </button>
                            <button type="button" onClick={() => handleSaveEdit(msg._id)} className="px-gutter-md py-1 rounded text-label-md bg-primary text-on-primary hover:bg-brand-indigo cursor-pointer">
                              Save
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : isDeleted ? (
                      <p className="text-body-md italic text-on-surface-variant">This message was deleted</p>
                    ) : (
                      <div className="flex flex-col gap-gutter-sm">
                        {msg.fileUrl && (
                          <div className="mt-gutter-xs">
                            <MessageAttachment msg={msg} onPreview={setPreviewImage} />
                          </div>
                        )}
                        {msg.content && (
                          <div
                            className="wc-message text-body-md text-on-surface break-words select-text"
                            onClick={handleFormattedMessageClick}
                            dangerouslySetInnerHTML={{ __html: formatAndSanitizeMessage(msg.content, user?.username) }}
                          />
                        )}
                        {!first && (msg.isEdited || isOwn) && (
                          <span className="inline-flex items-center gap-1 text-label-md text-on-surface-variant">
                            {msg.isEdited && '(edited)'}
                            {isOwn && <ReadReceipt msg={msg} />}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Reactions + thread link */}
                    {!isDeleted && ((msg.reactions && msg.reactions.length > 0) || msg.replyCount > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {(msg.reactions || []).map((r, ri) => {
                          const hasReacted = r.users?.some((u) => (u._id || u) === user?._id);
                          const reactorNames = (r.users || []).map((u) => (typeof u === 'object' && u.username ? u.username : null)).filter(Boolean);
                          return (
                            <div key={ri} className="relative group/reaction">
                              <button
                                type="button"
                                onClick={() => onReactMessage && onReactMessage(msg._id, r.emoji)}
                                aria-pressed={hasReacted}
                                aria-label={`${r.emoji} ${r.users?.length || 0}${hasReacted ? ', you reacted' : ''}`}
                                className={`inline-flex items-center gap-1 h-6 px-2 rounded-full text-label-md tabular-nums border transition-colors duration-state-change cursor-pointer ${
                                  hasReacted
                                    ? 'bg-primary-container/70 border-brand-indigo/60 text-on-primary-container'
                                    : 'bg-surface-container border-outline-variant/70 text-on-surface-variant hover:bg-surface-high'
                                }`}
                              >
                                <span>{r.emoji}</span>
                                <span>{r.users?.length || 0}</span>
                              </button>
                              {reactorNames.length > 0 && (
                                <div className="pointer-events-none opacity-0 group-hover/reaction:opacity-100 group-focus-within/reaction:opacity-100 transition-opacity duration-state-change absolute bottom-full mb-1.5 left-0 z-30 min-w-[140px] max-w-[220px] rounded-md bg-surface-container border border-outline-variant/60 shadow-2xl p-gutter-sm">
                                  <div className="flex items-center gap-1.5 pb-1 mb-1 border-b border-outline-variant/60 text-label-sm text-on-surface">
                                    <span>{r.emoji}</span>
                                    <span>Reacted by</span>
                                  </div>
                                  <ul className="flex flex-col gap-0.5 text-label-md text-on-surface-variant">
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
                        {msg.reactions?.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setEmojiPickerMsgId((prev) => (prev === msg._id ? null : msg._id))}
                            className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-surface-container border border-outline-variant/70 text-on-surface-variant hover:text-on-surface hover:bg-surface-high cursor-pointer"
                            aria-label="Add reaction"
                            title="Add reaction"
                          >
                            <Icon name="plus" className="w-3 h-3" />
                          </button>
                        )}
                        {msg.replyCount > 0 && (
                          <button
                            type="button"
                            onClick={() => onOpenThread && onOpenThread(msg)}
                            className="inline-flex items-center gap-1 ml-1 text-label-sm text-on-primary-container hover:underline cursor-pointer"
                          >
                            <Icon name="message-square" className="w-3.5 h-3.5" />
                            {msg.replyCount} {msg.replyCount === 1 ? 'reply' : 'replies'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Hover toolbar */}
                  {!isDeleted && !isEditing && (
                    <div
                      className={`absolute right-gutter-xl -top-3 z-10 flex items-center gap-0.5 p-0.5 rounded-md glass shadow-lg transition-opacity duration-state-change ${
                        emojiPickerMsgId === msg._id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                      }`}
                      role="toolbar"
                      aria-label="Message actions"
                    >
                      {QUICK_EMOJIS.map((emoji) => (
                        <button key={emoji} type="button" onClick={() => onReactMessage && onReactMessage(msg._id, emoji)} className={`${toolBtn} text-[15px]`} title={`React with ${emoji}`}>
                          {emoji}
                        </button>
                      ))}
                      <div className="relative">
                        <button type="button" onClick={() => setEmojiPickerMsgId((prev) => (prev === msg._id ? null : msg._id))} className={toolBtn} title="More emojis" aria-label="Open emoji picker">
                          <Icon name="smile" className="w-4 h-4" />
                        </button>
                        {emojiPickerMsgId === msg._id && (
                          <EmojiPickerPopover alignRight onSelect={(emoji) => onReactMessage && onReactMessage(msg._id, emoji)} onClose={() => setEmojiPickerMsgId(null)} />
                        )}
                      </div>
                      <span className="w-px h-4 bg-outline-variant mx-0.5" aria-hidden="true" />
                      <button type="button" onClick={() => onOpenThread && onOpenThread(msg)} className={toolBtn} title="Reply in thread" aria-label="Reply in thread">
                        <Icon name="reply" className="w-4 h-4" />
                      </button>
                      {onPinMessage && (
                        <button type="button" onClick={() => onPinMessage(msg._id)} className={`${toolBtn} ${msg.isPinned ? 'text-warning' : ''}`} title={msg.isPinned ? 'Unpin message' : 'Pin message'} aria-pressed={Boolean(msg.isPinned)}>
                          <Icon name="pin" className="w-4 h-4" />
                        </button>
                      )}
                      {onStarMessage && (
                        <button type="button" onClick={() => onStarMessage(msg._id)} className={`${toolBtn} ${isStarred ? 'text-warning' : ''}`} title={isStarred ? 'Unstar message' : 'Star message'} aria-pressed={isStarred}>
                          <Icon name="star" className="w-4 h-4" filled={isStarred} />
                        </button>
                      )}
                      {isOwn && (
                        <>
                          <span className="w-px h-4 bg-outline-variant mx-0.5" aria-hidden="true" />
                          <button type="button" onClick={() => startEditing(msg)} className={toolBtn} title="Edit message" aria-label="Edit message">
                            <Icon name="pencil" className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => onDeleteMessage && onDeleteMessage(msg._id)} className={`${toolBtn} hover:!text-danger`} title="Delete message" aria-label="Delete message">
                            <Icon name="trash" className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}

      <div ref={bottomRef} />
    </div>
  );
}
