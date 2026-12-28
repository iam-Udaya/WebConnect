import { useState } from 'react';

export default function PinnedMessagesBar({
  pinnedMessages = [],
  onJumpToMessage,
  onUnpinMessage,
}) {
  const [expanded, setExpanded] = useState(false);

  if (!pinnedMessages.length) return null;

  const latest = pinnedMessages[0];

  const getPreviewText = (msg) => {
    if (msg.content) return msg.content;
    if (msg.fileName) return `📎 ${msg.fileName}`;
    return 'Attachment';
  };

  return (
    <div className="border-b border-amber-500/20 bg-slate-900/90 backdrop-blur-md z-20">
      {/* Compact Top Bar */}
      <div className="px-4 py-2 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onJumpToMessage && onJumpToMessage(latest._id)}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
          title="Jump to latest pinned message"
        >
          <span className="text-amber-400 text-sm flex-shrink-0">📌</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-amber-300 uppercase tracking-wider">
                Pinned ({pinnedMessages.length})
              </span>
              <span className="text-[11px] text-slate-400 truncate">
                <strong className="text-slate-200 font-medium">
                  @{latest.sender?.username}:
                </strong>{' '}
                {getPreviewText(latest)}
              </span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {pinnedMessages.length > 1 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="px-2 py-1 rounded-md text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/70 transition-colors"
            >
              {expanded ? 'Hide all ▲' : 'View all ▼'}
            </button>
          )}
          {onUnpinMessage && (
            <button
              type="button"
              onClick={() => onUnpinMessage(latest._id)}
              className="px-2 py-1 rounded-md text-[11px] text-slate-400 hover:text-amber-300 hover:bg-slate-800 transition-colors"
              title="Unpin latest message"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Expanded Pinned List */}
      {expanded && (
        <div className="px-4 pb-3 pt-1 space-y-2 max-h-56 overflow-y-auto border-t border-slate-800/80">
          {pinnedMessages.map((msg) => (
            <div
              key={msg._id}
              className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/50 hover:border-amber-500/30 transition-colors"
            >
              <button
                type="button"
                onClick={() => {
                  if (onJumpToMessage) onJumpToMessage(msg._id);
                  setExpanded(false);
                }}
                className="min-w-0 flex-1 text-left"
              >
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="font-semibold text-indigo-300">
                    @{msg.sender?.username}
                  </span>
                  {msg.pinnedBy?.username && (
                    <span className="text-slate-500">
                      pinned by @{msg.pinnedBy.username}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-200 truncate mt-0.5">
                  {getPreviewText(msg)}
                </p>
              </button>

              {onUnpinMessage && (
                <button
                  type="button"
                  onClick={() => onUnpinMessage(msg._id)}
                  className="px-2 py-1 rounded-md text-[11px] text-slate-400 hover:text-red-400 hover:bg-slate-900/60 transition-colors flex-shrink-0"
                  title="Unpin message"
                >
                  Unpin
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
