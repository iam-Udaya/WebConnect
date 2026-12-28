import { useState, useRef, useEffect, useMemo } from 'react';
import api from '../api/axios';
import Avatar from './Avatar';
import Icon from './Icon';
import EmojiPickerPopover from './EmojiPickerPopover';

export default function MessageInput({
  onSend,
  onTyping,
  onStopTyping,
  disabled,
  mentionUsers = [],
  externalFile = null,
  onClearExternalFile,
  placeholder,
}) {
  const [message, setMessage] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);

  // @mention autocomplete state
  const [mentionQuery, setMentionQuery] = useState(null); // { query, startIndex } | null
  const [mentionIndex, setMentionIndex] = useState(0);

  // Voice recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const mediaStreamRef = useRef(null);

  // Accept file dropped onto the chat area
  useEffect(() => {
    if (externalFile) {
      setSelectedFile(externalFile);
      if (onClearExternalFile) onClearExternalFile();
    }
  }, [externalFile, onClearExternalFile]);

  // Cleanup audio tracks on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const filteredMentions = useMemo(() => {
    if (!mentionQuery) return [];
    const q = mentionQuery.query.toLowerCase();
    return mentionUsers
      .filter((u) => u.username?.toLowerCase().includes(q))
      .slice(0, 6);
  }, [mentionQuery, mentionUsers]);

  const insertMention = (username) => {
    if (!mentionQuery) return;
    const cursor = textareaRef.current?.selectionStart ?? message.length;
    const before = message.slice(0, mentionQuery.startIndex);
    const after = message.slice(cursor);
    const inserted = `@${username} `;
    const nextValue = `${before}${inserted}${after}`;

    setMessage(nextValue);
    setMentionQuery(null);
    setMentionIndex(0);

    requestAnimationFrame(() => {
      if (textareaRef.current) {
        const pos = before.length + inserted.length;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(pos, pos);
      }
    });
  };

  const handleInputChange = (e) => {
    const val = e.target.value;
    setMessage(val);

    // Detect @mention trigger before cursor
    const cursor = e.target.selectionStart ?? val.length;
    const beforeCursor = val.slice(0, cursor);
    const mentionMatch = beforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_.-]*)$/);
    if (mentionMatch) {
      const startIndex = beforeCursor.lastIndexOf('@');
      setMentionQuery({ query: mentionMatch[1], startIndex });
      setMentionIndex(0);
    } else {
      setMentionQuery(null);
    }

    if (disabled) return;

    if (val.trim()) {
      if (onTyping) onTyping();

      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        if (onStopTyping) onStopTyping();
      }, 1500);
    } else {
      if (onStopTyping) onStopTyping();
    }
  };

  const handleFileSelect = (e) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const removeSelectedFile = () => {
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ── Voice Recording Handlers ────────────────────────────────
  const startRecording = async () => {
    if (disabled || uploading || isRecording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);

      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      alert('Could not access microphone: ' + (err.message || 'Permission denied'));
    }
  };

  const cancelRecording = () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    setIsRecording(false);
    setRecordSeconds(0);
    audioChunksRef.current = [];
  };

  const stopAndSendRecording = async () => {
    if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') return;

    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    setUploading(true);

    const recorder = mediaRecorderRef.current;

    recorder.onstop = async () => {
      try {
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        }

        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const audioFile = new File([audioBlob], `voice_${Date.now()}.webm`, {
          type: 'audio/webm',
        });

        const formData = new FormData();
        formData.append('file', audioFile);

        // The server returns an upload id; the message references it, never a URL.
        const { data } = await api.post('/rooms/upload', formData);
        onSend('', data);
      } catch (err) {
        alert('Voice note upload failed: ' + (err.response?.data?.message || err.message));
      } finally {
        setUploading(false);
        setIsRecording(false);
        setRecordSeconds(0);
        audioChunksRef.current = [];
      }
    };

    recorder.stop();
  };

  const formatRecordingTime = (secs) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  };

  // ── Standard Text Submit ────────────────────────────────────
  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = message.trim();
    if ((!trimmed && !selectedFile) || disabled || uploading) return;

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (onStopTyping) onStopTyping();

    let uploaded = null;

    if (selectedFile) {
      setUploading(true);
      try {
        const formData = new FormData();
        formData.append('file', selectedFile);
        const { data } = await api.post('/rooms/upload', formData);
        uploaded = data;
      } catch (err) {
        alert('File upload failed: ' + (err.response?.data?.message || err.message));
        setUploading(false);
        return;
      } finally {
        setUploading(false);
      }
    }

    onSend(trimmed, uploaded);

    setMessage('');
    setMentionQuery(null);
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePaste = (e) => {
    if (disabled || uploading) return;
    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          const ext = item.type.split('/')[1] || 'png';
          const file = new File([blob], `pasted_${Date.now()}.${ext}`, { type: item.type });
          setSelectedFile(file);
        }
        break;
      }
    }
  };

  const handleKeyDown = (e) => {
    if (mentionQuery && filteredMentions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((prev) => (prev + 1) % filteredMentions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((prev) => (prev - 1 + filteredMentions.length) % filteredMentions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = filteredMentions[mentionIndex] || filteredMentions[0];
        if (chosen) insertMention(chosen.username);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const insertEmoji = (emoji) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? message.length;
    const end = el?.selectionEnd ?? message.length;
    const next = `${message.slice(0, start)}${emoji}${message.slice(end)}`;
    setMessage(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };

  const iconBtn =
    'inline-flex items-center justify-center w-9 h-9 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-high transition-colors duration-state-change cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0';
  const canSend = (message.trim() || selectedFile) && !disabled && !uploading;

  return (
    <div className="flex flex-col gap-gutter-xs">
      {selectedFile && (
        <div className="flex items-center gap-gutter-sm self-start max-w-full px-gutter-md py-1.5 rounded bg-surface-container border border-outline-variant/70 text-body-sm text-on-surface">
          <Icon name="paperclip" className="w-4 h-4 text-brand-indigo" />
          <span className="truncate max-w-[220px]">{selectedFile.name}</span>
          <span className="text-mono-sm font-mono text-on-surface-variant">{(selectedFile.size / 1024).toFixed(1)} KB</span>
          <button type="button" onClick={removeSelectedFile} className="ml-1 text-on-surface-variant hover:text-danger cursor-pointer" aria-label="Remove attachment">
            <Icon name="x" className="w-4 h-4" />
          </button>
        </div>
      )}

      {isRecording ? (
        <div className="flex items-center justify-between gap-gutter-md rounded-md bg-error-container/80 border border-danger/40 px-gutter-md py-gutter-sm" role="status">
          <div className="flex items-center gap-gutter-sm text-on-error-container">
            <span className="w-2.5 h-2.5 rounded-full bg-danger animate-pulse" aria-hidden="true" />
            <span className="text-label-md">Recording voice note</span>
            <span className="text-mono-sm font-mono tabular-nums">{formatRecordingTime(recordSeconds)}</span>
          </div>
          <div className="flex items-center gap-gutter-sm">
            <button type="button" onClick={cancelRecording} disabled={uploading} className="px-gutter-md py-1.5 rounded text-label-md text-on-surface-variant hover:text-on-surface hover:bg-surface-high cursor-pointer">
              Cancel
            </button>
            <button type="button" onClick={stopAndSendRecording} disabled={uploading} className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded text-label-md bg-error text-on-error hover:bg-danger cursor-pointer disabled:opacity-60">
              <Icon name="send" className="w-3.5 h-3.5" />
              {uploading ? 'Sending…' : 'Send voice note'}
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className={`relative flex items-end gap-gutter-xs p-gutter-xs pl-gutter-sm rounded-md bg-surface-container/80 border transition-colors duration-state-change ${
            disabled ? 'border-outline-variant/40 opacity-70' : 'border-outline-variant/70 focus-within:border-brand-indigo/70 focus-within:ring-2 focus-within:ring-brand-indigo/20'
          }`}
        >
          <input type="file" ref={fileInputRef} onChange={handleFileSelect} className="hidden" disabled={disabled || uploading} />

          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={disabled || uploading} className={iconBtn} title="Attach file or image" aria-label="Attach file or image">
            <Icon name="paperclip" className="w-[18px] h-[18px]" />
          </button>

          <div className="flex-1 relative min-w-0">
            {mentionQuery && filteredMentions.length > 0 && (
              <div
                role="listbox"
                aria-label="Mention a user"
                className="absolute bottom-full mb-gutter-sm left-0 w-64 max-w-full rounded-md bg-surface-container border border-outline-variant/60 shadow-2xl overflow-hidden z-30 py-1 animate-surface-enter"
              >
                <div className="px-gutter-md py-1 text-label-sm uppercase tracking-wider text-on-surface-variant border-b border-outline-variant/60">Mention member</div>
                {filteredMentions.map((u, idx) => (
                  <button
                    key={u._id || u.username}
                    type="button"
                    role="option"
                    aria-selected={idx === mentionIndex}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertMention(u.username);
                    }}
                    className={`w-full flex items-center gap-gutter-sm px-gutter-md py-1.5 text-left text-body-sm transition-colors cursor-pointer ${
                      idx === mentionIndex ? 'bg-primary-container text-on-primary-container' : 'text-on-surface hover:bg-surface-high'
                    }`}
                  >
                    <Avatar user={u} size="sm" online={u.isOnline ? true : undefined} />
                    <span className="font-medium truncate flex-1">@{u.username}</span>
                  </button>
                ))}
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={1}
              value={message}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              disabled={disabled || uploading}
              placeholder={disabled ? 'Select a room to start chatting…' : placeholder || 'Type a message…'}
              aria-label="Message"
              maxLength={1000}
              className="block w-full px-gutter-xs py-2 bg-transparent text-body-md text-on-surface placeholder:text-on-surface-variant resize-none focus:outline-none disabled:cursor-not-allowed"
              style={{ minHeight: '36px', maxHeight: '160px' }}
              onInput={(e) => {
                e.target.style.height = 'auto';
                e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px';
              }}
            />
          </div>

          {message.length > 800 && (
            <span className={`self-center text-mono-sm font-mono tabular-nums ${message.length >= 1000 ? 'text-danger' : 'text-on-surface-variant'}`} aria-live="polite">
              {message.length}/1000
            </span>
          )}

          <div className="relative">
            <button type="button" onClick={() => setShowEmoji((v) => !v)} disabled={disabled || uploading} className={iconBtn} title="Insert emoji" aria-label="Insert emoji" aria-expanded={showEmoji}>
              <Icon name="smile" className="w-[18px] h-[18px]" />
            </button>
            {showEmoji && <EmojiPickerPopover openUp alignRight onSelect={insertEmoji} onClose={() => setShowEmoji(false)} />}
          </div>

          <button type="button" onClick={startRecording} disabled={disabled || uploading} className={iconBtn} title="Record voice message" aria-label="Record voice message">
            <Icon name="mic" className="w-[18px] h-[18px]" />
          </button>

          <button
            type="submit"
            disabled={!canSend}
            className="inline-flex items-center justify-center w-11 h-9 rounded bg-primary text-on-primary hover:bg-brand-indigo disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-state-change cursor-pointer shrink-0"
            aria-label="Send message"
          >
            {uploading ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Icon name="send" className="w-[18px] h-[18px]" />}
          </button>
        </form>
      )}
    </div>
  );
}
