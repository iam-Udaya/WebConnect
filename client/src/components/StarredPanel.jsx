import { useState, useEffect } from 'react';
import api from '../api/axios';
import Avatar from './Avatar';
import { formatAndSanitizeMessage, handleFormattedMessageClick } from '../utils/sanitize';

export default function StarredPanel({
  onClose,
  onUnstar,
  onJumpToMessage,
  currentRoomId,
  currentUser,
}) {
  const [starred, setStarred] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get('/rooms/messages/starred')
      .then(({ data }) => setStarred(data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleUnstarClick = async (messageId) => {
    setStarred((prev) => prev.filter((m) => m._id !== messageId));
    if (onUnstar) {
      await onUnstar(messageId);
    } else {
      await api.post(`/rooms/messages/${messageId}/star`).catch(console.error);
    }
  };

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="w-80 md:w-96 bg-slate-900 border-l border-slate-800 flex flex-col h-full z-30 shadow-2xl">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-900/90 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <span className="text-amber-400">⭐</span>
          <h3 className="text-white font-semibold text-sm">Starred Messages</h3>
          <span className="text-[11px] text-slate-400 font-mono">({starred.length})</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-white text-xs px-2 py-1 rounded-lg hover:bg-slate-800 transition-colors"
          title="Close starred messages"
        >
          ✕
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {loading ? (
          <div className="py-10 flex justify-center">
            <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : starred.length === 0 ? (
          <div className="py-12 text-center px-4">
            <div className="text-3xl mb-2">⭐</div>
            <p className="text-slate-300 text-sm font-medium">No starred messages yet</p>
            <p className="text-slate-500 text-xs mt-1">
              Hover over any message and click ⭐ to bookmark it here for quick reference.
            </p>
          </div>
        ) : (
          starred.map((msg) => {
            const msgRoomId = msg.room?._id || msg.room;
            const isInCurrentRoom = Boolean(currentRoomId && msgRoomId === currentRoomId);

            return (
              <div
                key={msg._id}
                className="p-3 rounded-xl bg-slate-800/70 border border-slate-700/60 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar user={msg.sender} size="xs" />
                    <span className="text-xs font-semibold text-slate-200 truncate">
                      {msg.sender?.username}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900/80 text-indigo-300 border border-slate-700/60 truncate">
                      {msg.room?.name ? `#${msg.room.name}` : 'DM'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleUnstarClick(msg._id)}
                    className="text-amber-400 hover:text-slate-400 text-xs p-1 transition-colors flex-shrink-0"
                    title="Remove star"
                  >
                    ⭐
                  </button>
                </div>

                {msg.content ? (
                  <div
                    onClick={handleFormattedMessageClick}
                    className="text-xs text-slate-200 leading-relaxed break-words"
                    dangerouslySetInnerHTML={{
                      __html: formatAndSanitizeMessage(msg.content, currentUser?.username),
                    }}
                  />
                ) : (
                  <p className="text-xs text-slate-400 italic">
                    📎 {msg.fileName || 'Attachment'}
                  </p>
                )}

                <div className="flex items-center justify-between pt-1 border-t border-slate-700/40">
                  <span className="text-[10px] text-slate-500">{formatTime(msg.createdAt)}</span>
                  {isInCurrentRoom && onJumpToMessage && (
                    <button
                      type="button"
                      onClick={() => onJumpToMessage(msg._id)}
                      className="text-[11px] text-indigo-400 hover:text-indigo-300 font-medium"
                    >
                      Jump to message →
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
