import { useState, useEffect, useRef } from 'react';
import Avatar from './Avatar';
import api from '../api/axios';

export default function SearchPanel({ roomId, onClose, onSelectMessage }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef(null);
  const debounceRef = useRef(null);

  // Auto-focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Debounced search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!query.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }

    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      setSearched(true);
      try {
        const { data } = await api.get(`/rooms/${roomId}/messages/search`, {
          params: { q: query.trim() },
        });
        setResults(data);
      } catch (err) {
        console.error('Search failed:', err);
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, roomId]);

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    if (isToday) {
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' }) +
      ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // Highlight matching text
  const highlightText = (text, searchQuery) => {
    if (!searchQuery.trim()) return text;
    const regex = new RegExp(`(${searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
    const parts = text.split(regex);
    return parts.map((part, i) =>
      regex.test(part) ? (
        <mark key={i} className="bg-amber-400/30 text-amber-300 rounded-sm px-0.5">{part}</mark>
      ) : (
        part
      )
    );
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') onClose();
  };

  return (
    <div className="absolute inset-0 bg-slate-950/95 backdrop-blur-md z-30 flex flex-col">
      {/* Search Header */}
      <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-3">
        <svg className="w-5 h-5 text-indigo-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search messages in this room..."
          className="flex-1 bg-transparent text-white placeholder-slate-500 focus:outline-none text-sm"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="text-slate-500 hover:text-slate-300 text-xs px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
          >
            Clear
          </button>
        )}
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-white text-sm px-2 py-1 rounded-lg hover:bg-slate-800 transition-colors"
        >
          Esc
        </button>
      </div>

      {/* Results */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="flex flex-col items-center gap-3">
              <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-slate-500 text-xs">Searching...</p>
            </div>
          </div>
        ) : results.length > 0 ? (
          <div className="divide-y divide-slate-800/60">
            <div className="px-4 py-2 bg-slate-900/40">
              <span className="text-[11px] text-slate-500 font-medium">
                {results.length} result{results.length !== 1 ? 's' : ''} found
              </span>
            </div>
            {results.map((msg) => (
              <button
                key={msg._id}
                onClick={() => {
                  if (onSelectMessage) onSelectMessage(msg._id);
                  onClose();
                }}
                className="w-full text-left px-4 py-3 hover:bg-slate-800/40 transition-colors group"
              >
                <div className="flex items-start gap-3">
                  <Avatar user={msg.sender} size="sm" className="mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-semibold text-slate-300">
                        {msg.sender?.username}
                      </span>
                      <span className="text-[10px] text-slate-600">
                        {formatTime(msg.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-400 truncate group-hover:text-slate-300 transition-colors">
                      {highlightText(msg.content, query)}
                    </p>
                  </div>
                  <svg className="w-4 h-4 text-slate-600 group-hover:text-indigo-400 flex-shrink-0 mt-1 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </div>
              </button>
            ))}
          </div>
        ) : searched && !loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="text-center">
              <div className="text-3xl mb-3">🔍</div>
              <p className="text-slate-400 font-medium text-sm">No messages found</p>
              <p className="text-slate-600 text-xs mt-1">Try a different search term</p>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center py-16">
            <div className="text-center">
              <div className="text-3xl mb-3">💬</div>
              <p className="text-slate-400 font-medium text-sm">Search messages</p>
              <p className="text-slate-600 text-xs mt-1">Type to find messages in this room</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
