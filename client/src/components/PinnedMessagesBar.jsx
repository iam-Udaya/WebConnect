import { useState } from 'react';
import Icon from './Icon';

const previewOf = (msg) => msg.content || (msg.fileName ? `Attachment: ${msg.fileName}` : 'Attachment');

export default function PinnedMessagesBar({ pinnedMessages = [], onJumpToMessage, onUnpinMessage }) {
  const [expanded, setExpanded] = useState(false);
  if (!pinnedMessages.length) return null;
  const latest = pinnedMessages[0];
  const count = pinnedMessages.length;

  const linkBtn = 'text-label-sm text-on-surface hover:text-on-primary-container cursor-pointer transition-colors duration-state-change';

  return (
    <div className="shrink-0 bg-surface-container/50 border-b border-outline-variant/60">
      <div className="h-9 px-gutter-lg md:px-gutter-xl flex items-center gap-gutter-sm">
        <Icon name="pin" className="w-4 h-4 text-brand-indigo" />
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="min-w-0 flex-1 flex items-baseline gap-1.5 text-left cursor-pointer"
          title={count > 1 ? 'Show all pinned messages' : 'Show pinned message'}
        >
          <span className="text-label-sm text-on-surface shrink-0">
            {count} pinned {count === 1 ? 'message' : 'messages'}
          </span>
          <span className="text-body-sm text-on-surface-variant truncate">— {previewOf(latest)}</span>
        </button>
        <button type="button" onClick={() => onJumpToMessage && onJumpToMessage(latest._id)} className={linkBtn}>
          Jump to
        </button>
        {onUnpinMessage && (
          <button type="button" onClick={() => onUnpinMessage(latest._id)} className="text-label-sm text-on-surface-variant hover:text-danger cursor-pointer" title="Unpin latest message">
            Unpin
          </button>
        )}
      </div>

      {expanded && (
        <ul className="px-gutter-lg md:px-gutter-xl pb-gutter-sm flex flex-col gap-gutter-xs max-h-56 overflow-y-auto animate-surface-enter">
          {pinnedMessages.map((msg) => (
            <li key={msg._id} className="flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded bg-surface-container border border-outline-variant/60">
              <button
                type="button"
                onClick={() => {
                  onJumpToMessage?.(msg._id);
                  setExpanded(false);
                }}
                className="min-w-0 flex-1 text-left cursor-pointer"
              >
                <span className="flex items-center gap-gutter-sm text-label-md">
                  <span className="text-on-surface">@{msg.sender?.username}</span>
                  {msg.pinnedBy?.username && <span className="text-on-surface-variant">pinned by @{msg.pinnedBy.username}</span>}
                </span>
                <span className="block text-body-sm text-on-surface-variant truncate">{previewOf(msg)}</span>
              </button>
              {onUnpinMessage && (
                <button type="button" onClick={() => onUnpinMessage(msg._id)} className="text-label-sm text-on-surface-variant hover:text-danger cursor-pointer shrink-0" title="Unpin message">
                  Unpin
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
