import { useState, useRef, useEffect, useMemo } from 'react';
import api from '../api/axios';
import Avatar from './Avatar';

export default function MessageInput({
  onSend,
  onTyping,
  onStopTyping,
  disabled,
  mentionUsers = [],
  externalFile = null,
  onClearExternalFile,
}) {
  const [message, setMessage] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);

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

        const { data } = await api.post('/rooms/upload', formData);
        onSend('', data.fileUrl, data.fileName, 'audio/webm');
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

    let uploadedFileData = { fileUrl: '', fileName: '', fileType: '' };

    if (selectedFile) {
      setUploading(true);
      try {
        const formData = new FormData();
        formData.append('file', selectedFile);
        const { data } = await api.post('/rooms/upload', formData);
        uploadedFileData = data;
      } catch (err) {
        alert('File upload failed: ' + (err.response?.data?.message || err.message));
        setUploading(false);
        return;
      } finally {
        setUploading(false);
      }
    }

    onSend(trimmed, uploadedFileData.fileUrl, uploadedFileData.fileName, uploadedFileData.fileType);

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

  return (
    <div className="px-4 py-3 border-t border-slate-700/50 bg-slate-900/60 backdrop-blur-md flex flex-col gap-2">
      {/* File Attachment Badge Preview */}
      {selectedFile && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-indigo-300 w-max max-w-full">
          <div className="flex items-center gap-2 truncate">
            <span>📎</span>
            <span className="truncate max-w-[200px]">{selectedFile.name}</span>
            <span className="text-[10px] text-slate-500 font-mono">
              ({(selectedFile.size / 1024).toFixed(1)} KB)
            </span>
          </div>
          <button
            type="button"
            onClick={removeSelectedFile}
            className="ml-3 text-slate-400 hover:text-red-400 text-xs font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {isRecording ? (
        /* Voice Recording Active Bar */
        <div className="flex items-center justify-between gap-3 bg-red-950/40 border border-red-500/30 rounded-xl px-4 py-2.5">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-red-500 animate-pulse" />
            <span className="text-red-400 text-xs font-semibold">Recording Voice Note...</span>
            <span className="text-white text-xs font-mono font-bold">{formatRecordingTime(recordSeconds)}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cancelRecording}
              disabled={uploading}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={stopAndSendRecording}
              disabled={uploading}
              className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-red-600/30 transition-all"
            >
              {uploading ? 'Sending...' : 'Send Voice Note'}
            </button>
          </div>
        </div>
      ) : (
        /* Regular Message Form */
        <form onSubmit={handleSubmit} className="flex items-end gap-2">
          {/* Hidden File Input */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            className="hidden"
            disabled={disabled || uploading}
          />

          {/* Attachment Button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled || uploading}
            className="w-11 h-11 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 rounded-xl transition-all flex items-center justify-center flex-shrink-0 border border-slate-700/80"
            title="Attach file or image"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13"
              />
            </svg>
          </button>

          {/* Voice Record Button */}
          <button
            type="button"
            onClick={startRecording}
            disabled={disabled || uploading}
            className="w-11 h-11 bg-slate-800 hover:bg-slate-700 hover:text-red-400 disabled:opacity-40 text-slate-300 rounded-xl transition-all flex items-center justify-center flex-shrink-0 border border-slate-700/80"
            title="Record voice message"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
              />
            </svg>
          </button>

          {/* Message Input */}
          <div className="flex-1 relative">
            {/* @mention Autocomplete Popover */}
            {mentionQuery && filteredMentions.length > 0 && (
              <div
                role="listbox"
                aria-label="Mention a user"
                className="absolute bottom-full mb-2 left-0 w-64 max-w-full bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-xl shadow-2xl overflow-hidden z-30 py-1"
              >
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-800">
                  Mention Member
                </div>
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
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors ${
                      idx === mentionIndex
                        ? 'bg-indigo-600/30 text-white'
                        : 'text-slate-300 hover:bg-slate-800/80'
                    }`}
                  >
                    <Avatar user={u} size="xs" />
                    <span className="font-medium truncate flex-1">@{u.username}</span>
                    {u.isOnline && (
                      <span className="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0" title="Online in room" />
                    )}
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
              placeholder={disabled ? 'Select a room to start chatting...' : 'Type a message... (@ to mention, Enter to send)'}
              maxLength={1000}
              className="w-full px-4 py-3 bg-slate-800/80 border border-slate-700/80 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent resize-none transition-all disabled:opacity-50 disabled:cursor-not-allowed text-sm"
              style={{ minHeight: '46px', maxHeight: '120px' }}
              onInput={(e) => {
                e.target.style.height = 'auto';
                e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
              }}
            />
            {message.length > 800 && (
              <span className="absolute bottom-2 right-3 text-xs text-slate-500 font-mono">
                {message.length}/1000
              </span>
            )}
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={(!message.trim() && !selectedFile) || disabled || uploading}
            className="w-11 h-11 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl transition-all duration-200 flex items-center justify-center flex-shrink-0 shadow-lg shadow-indigo-600/30 hover:shadow-indigo-500/50"
          >
            {uploading ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg
                className="w-5 h-5 transform rotate-45 -translate-x-0.5 translate-y-0.5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            )}
          </button>
        </form>
      )}
    </div>
  );
}
