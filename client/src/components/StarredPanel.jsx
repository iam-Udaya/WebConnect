import { useState, useEffect } from 'react';
import api from '../api/axios';
import Avatar from './Avatar';
import Icon from './Icon';
import SidePanel from './SidePanel';
import { formatRelativeTime } from '../utils/time';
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

  return (
    <SidePanel title="Starred messages" subtitle={loading ? undefined : `${starred.length} saved`} icon="star" onClose={onClose}>
      <div className="p-gutter-md flex flex-col gap-gutter-sm">
        {loading ? (
          <div className="py-gutter-xl flex justify-center" aria-busy="true">
            <span className="w-5 h-5 border-2 border-warning border-t-transparent rounded-full animate-spin" />
          </div>
        ) : starred.length === 0 ? (
          <div className="py-section px-gutter-lg text-center flex flex-col items-center gap-gutter-sm">
            <div className="w-12 h-12 rounded-md bg-surface-container text-warning flex items-center justify-center">
              <Icon name="star" className="w-6 h-6" />
            </div>
            <p className="text-title-md text-on-surface">No starred messages yet</p>
            <p className="text-body-sm text-on-surface-variant">Hover over a message and choose the star to keep it here.</p>
          </div>
        ) : (
          starred.map((msg) => {
            const msgRoomId = msg.room?._id || msg.room;
            const isInCurrentRoom = Boolean(currentRoomId && msgRoomId === currentRoomId);
            return (
              <article key={msg._id} className="p-gutter-md rounded-md bg-surface-container border border-outline-variant/60 flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <Avatar user={msg.sender} size="sm" />
                    <span className="text-label-md text-on-surface truncate">{msg.sender?.username}</span>
                    <span className="text-label-sm px-1.5 py-0.5 rounded-sm bg-primary-container text-on-primary-container truncate">
                      {msg.room?.name ? `#${msg.room.name}` : 'DM'}
                    </span>
                  </div>
                  <button type="button" onClick={() => handleUnstarClick(msg._id)} className="inline-flex items-center justify-center w-7 h-7 rounded text-warning hover:text-on-surface-variant hover:bg-surface-high cursor-pointer" title="Remove star" aria-label="Remove star">
                    <Icon name="star" className="w-4 h-4" filled />
                  </button>
                </div>
                {msg.content ? (
                  <div
                    onClick={handleFormattedMessageClick}
                    className="wc-message text-body-sm text-on-surface break-words select-text"
                    dangerouslySetInnerHTML={{ __html: formatAndSanitizeMessage(msg.content, currentUser?.username) }}
                  />
                ) : (
                  <p className="flex items-center gap-1.5 text-body-sm text-on-surface-variant">
                    <Icon name="paperclip" className="w-3.5 h-3.5" /> {msg.fileName || 'Attachment'}
                  </p>
                )}
                <div className="flex items-center justify-between pt-gutter-sm border-t border-outline-variant/50">
                  <span className="text-label-md text-on-surface-variant tabular-nums">{formatRelativeTime(msg.createdAt)}</span>
                  {isInCurrentRoom && onJumpToMessage && (
                    <button type="button" onClick={() => onJumpToMessage(msg._id)} className="inline-flex items-center gap-1 text-label-sm text-on-primary-container hover:underline cursor-pointer">
                      Jump to message <Icon name="chevron-right" className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </SidePanel>
  );
}
