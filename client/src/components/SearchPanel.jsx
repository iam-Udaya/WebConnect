import { useState, useEffect, useRef } from 'react';
import Avatar from './Avatar';
import Icon from './Icon';
import { formatRelativeTime } from '../utils/time';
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

  // Highlight matching text (case-insensitive, no stateful global regex).
  const highlightText = (text = '', searchQuery) => {
    const q = searchQuery.trim();
    if (!q) return text;
    const regex = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
    return text.split(regex).map((part, i) =>
      part.toLowerCase() === q.toLowerCase() ? (
        <mark key={i} className="bg-warning/30 text-on-surface rounded-sm px-0.5">
          {part}
        </mark>
      ) : (
        part
      )
    );
  };

  const empty = (icon, title, text) => (
    <div className="flex flex-col items-center text-center gap-gutter-sm py-section px-gutter-lg">
      <div className="w-12 h-12 rounded-md bg-surface-container text-on-surface-variant flex items-center justify-center">
        <Icon name={icon} className="w-6 h-6" />
      </div>
      <p className="text-title-md text-on-surface">{title}</p>
      <p className="text-body-sm text-on-surface-variant">{text}</p>
    </div>
  );

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-surface/95 backdrop-blur-md animate-surface-enter" role="dialog" aria-label="Search messages">
      <div className="h-12 shrink-0 px-gutter-lg md:px-gutter-xl flex items-center gap-gutter-md border-b border-outline-variant/60">
        <Icon name="search" className="w-[18px] h-[18px] text-brand-indigo" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
          placeholder="Search messages in this room…"
          aria-label="Search messages in this room"
          className="flex-1 bg-transparent text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} className="text-label-md text-on-surface-variant hover:text-on-surface px-gutter-sm py-1 rounded hover:bg-surface-container cursor-pointer">
            Clear
          </button>
        )}
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-label-md text-on-surface-variant hover:text-on-surface px-gutter-sm py-1 rounded border border-outline-variant/70 hover:bg-surface-container cursor-pointer" aria-label="Close search">
          Esc
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex justify-center py-section" aria-busy="true">
            <span className="w-5 h-5 border-2 border-brand-indigo border-t-transparent rounded-full animate-spin" />
          </div>
        ) : results.length > 0 ? (
          <div>
            <p className="px-gutter-lg md:px-gutter-xl py-gutter-sm text-label-md text-on-surface-variant" aria-live="polite">
              {results.length} result{results.length !== 1 ? 's' : ''}
            </p>
            <ul className="divide-y divide-outline-variant/40">
              {results.map((msg) => (
                <li key={msg._id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectMessage) onSelectMessage(msg._id);
                      onClose();
                    }}
                    className="group w-full text-left px-gutter-lg md:px-gutter-xl py-gutter-md flex items-start gap-gutter-md hover:bg-surface-container/60 transition-colors duration-state-change cursor-pointer"
                  >
                    <Avatar user={msg.sender} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-gutter-sm">
                        <span className="text-label-md text-on-surface">{msg.sender?.username}</span>
                        <span className="text-label-md text-on-surface-variant tabular-nums">{formatRelativeTime(msg.createdAt)}</span>
                      </div>
                      <p className="text-body-sm text-on-surface-variant truncate group-hover:text-on-surface">{highlightText(msg.content, query)}</p>
                    </div>
                    <Icon name="chevron-right" className="w-4 h-4 mt-1 text-on-surface-variant group-hover:text-brand-indigo" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : searched ? (
          empty('search', 'No messages found', 'Try a different word or phrase.')
        ) : (
          empty('message-square', 'Search messages', 'Type to find messages in this room.')
        )}
      </div>
    </div>
  );
}
