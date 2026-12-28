import { useEffect, useState, useCallback } from 'react';
import AudioPlayer from './AudioPlayer';
import Icon from './Icon';
import { currentFileUrl, refreshFileUrl } from '../utils/files';

const isImage = (msg) => msg.fileType?.startsWith('image/');
const isAudio = (msg) => msg.fileType?.startsWith('audio/');

/**
 * Renders an attachment from a signed URL and transparently refreshes the URL
 * once if it has expired (the server re-checks access when issuing a new one).
 */
export default function MessageAttachment({ msg, onPreview, variant = 'full' }) {
  const [url, setUrl] = useState(msg.fileUrl);
  const [retried, setRetried] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUrl(msg.fileUrl);
    setRetried(false);
    setFailed(false);
  }, [msg.fileUrl]);

  const handleError = useCallback(async () => {
    if (retried || !msg.upload) {
      setFailed(true);
      return;
    }
    setRetried(true);
    try {
      setUrl(await refreshFileUrl(msg.upload));
    } catch {
      setFailed(true);
    }
  }, [retried, msg.upload]);

  const openDownload = useCallback(
    async (e) => {
      e.preventDefault();
      try {
        const fresh = await currentFileUrl({ ...msg, fileUrl: url });
        window.open(fresh, '_blank', 'noopener,noreferrer');
      } catch {
        setFailed(true);
      }
    },
    [msg, url]
  );

  if (!url) return null;
  if (failed) {
    return (
      <p className="inline-flex items-center gap-1.5 text-body-sm text-on-surface-variant italic">
        <Icon name="alert-circle" className="w-3.5 h-3.5" /> Attachment unavailable
      </p>
    );
  }

  if (isAudio(msg)) {
    return <AudioPlayer src={url} fileName={msg.fileName} onError={handleError} />;
  }

  if (isImage(msg)) {
    return (
      <img
        src={url}
        alt={msg.fileName || 'Attached image'}
        onError={handleError}
        onClick={onPreview ? () => onPreview(url) : undefined}
        loading="lazy"
        className={
          variant === 'compact'
            ? 'max-h-40 rounded-md object-cover border border-outline-variant/60'
            : 'min-w-10 min-h-10 max-w-[320px] max-h-[240px] rounded-md object-cover cursor-zoom-in hover:opacity-90 transition-opacity border border-outline-variant/60 bg-surface-container'
        }
      />
    );
  }

  return (
    <a
      href={url}
      onClick={openDownload}
      rel="noopener noreferrer"
      className="group inline-flex items-center gap-gutter-md max-w-sm p-gutter-sm pr-gutter-md rounded-md bg-surface-container border border-outline-variant/60 hover:border-brand-indigo/50 transition-colors duration-state-change"
    >
      <span className="w-9 h-9 rounded bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
        <Icon name="file" className="w-[18px] h-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-label-md text-on-surface truncate">{msg.fileName || 'Attachment'}</span>
        <span className="block text-label-md text-on-surface-variant">Open or download</span>
      </span>
      <Icon name="download" className="w-4 h-4 text-on-surface-variant group-hover:text-brand-indigo" />
    </a>
  );
}
