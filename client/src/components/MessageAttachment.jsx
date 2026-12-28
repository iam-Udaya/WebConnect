import { useEffect, useState, useCallback } from 'react';
import AudioPlayer from './AudioPlayer';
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
    return <p className="text-[11px] text-slate-500 italic">Attachment unavailable</p>;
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
        className={
          variant === 'compact'
            ? 'max-h-40 rounded-lg object-cover border border-black/20'
            : 'max-w-[280px] max-h-[220px] rounded-xl object-cover cursor-pointer hover:opacity-90 transition-opacity border border-black/20'
        }
      />
    );
  }

  return (
    <a
      href={url}
      onClick={openDownload}
      rel="noopener noreferrer"
      className="flex items-center gap-3 p-2.5 bg-slate-900/60 border border-slate-700/60 rounded-xl hover:bg-slate-900 transition-colors"
    >
      <span className="text-xl">📄</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-xs text-white truncate">{msg.fileName || 'Download Attachment'}</p>
        <span className="text-[10px] text-slate-400">Click to open/download</span>
      </div>
      <span className="text-xs text-indigo-400 font-bold">↓</span>
    </a>
  );
}
