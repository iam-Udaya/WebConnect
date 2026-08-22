import { useState, useRef } from 'react';
import api from '../api/axios';

export default function MessageInput({ onSend, onTyping, onStopTyping, disabled }) {
  const [message, setMessage] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const fileInputRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  const handleInputChange = (e) => {
    const val = e.target.value;
    setMessage(val);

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
        const { data } = await api.post('/rooms/upload', formData, {
          headers: { 'Content-Type': 'multipart/form-error' },
        });
        uploadedFileData = data;
      } catch (err) {
        alert('File upload failed');
        setUploading(false);
        return;
      } finally {
        setUploading(false);
      }
    }

    onSend(trimmed, uploadedFileData.fileUrl, uploadedFileData.fileName, uploadedFileData.fileType);

    setMessage('');
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleKeyDown = (e) => {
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

        {/* Message Input */}
        <div className="flex-1 relative">
          <textarea
            rows={1}
            value={message}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            disabled={disabled || uploading}
            placeholder={disabled ? 'Select a room to start chatting...' : 'Type a message... (Enter to send)'}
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
    </div>
  );
}
