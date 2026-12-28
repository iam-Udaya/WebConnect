import { useState, useEffect, useRef, useMemo } from 'react';

const EMOJI_CATALOG = [
  // Smileys & Emotion
  { emoji: '😀', name: 'grinning happy smile', category: 'Smileys' },
  { emoji: '😂', name: 'joy laugh tears funny', category: 'Smileys' },
  { emoji: '🥹', name: 'holding back tears touched', category: 'Smileys' },
  { emoji: '😍', name: 'heart eyes love', category: 'Smileys' },
  { emoji: '🤩', name: 'star struck excited wow', category: 'Smileys' },
  { emoji: '😎', name: 'sunglasses cool', category: 'Smileys' },
  { emoji: '🥳', name: 'party celebrate birthday', category: 'Smileys' },
  { emoji: '🤔', name: 'thinking hmm curious', category: 'Smileys' },
  { emoji: '😅', name: 'sweat smile nervous', category: 'Smileys' },
  { emoji: '😭', name: 'cry sob sad', category: 'Smileys' },
  { emoji: '🤯', name: 'mind blown shocked', category: 'Smileys' },
  { emoji: '😴', name: 'sleep tired zzz', category: 'Smileys' },
  // Gestures & People
  { emoji: '👍', name: 'thumbs up yes like approve', category: 'Gestures' },
  { emoji: '👎', name: 'thumbs down no dislike', category: 'Gestures' },
  { emoji: '👏', name: 'clap applause bravo', category: 'Gestures' },
  { emoji: '🙌', name: 'raising hands hooray', category: 'Gestures' },
  { emoji: '🙏', name: 'pray please thanks namaste', category: 'Gestures' },
  { emoji: '🤝', name: 'handshake deal agree', category: 'Gestures' },
  { emoji: '✌️', name: 'peace victory', category: 'Gestures' },
  { emoji: '💪', name: 'muscle strong flex', category: 'Gestures' },
  { emoji: '👀', name: 'eyes look watching', category: 'Gestures' },
  { emoji: '🫡', name: 'salute respect', category: 'Gestures' },
  // Hearts & Symbols
  { emoji: '❤️', name: 'red heart love', category: 'Symbols' },
  { emoji: '💜', name: 'purple heart', category: 'Symbols' },
  { emoji: '💙', name: 'blue heart', category: 'Symbols' },
  { emoji: '🔥', name: 'fire hot lit', category: 'Symbols' },
  { emoji: '✨', name: 'sparkles magic shine', category: 'Symbols' },
  { emoji: '💯', name: '100 hundred perfect', category: 'Symbols' },
  { emoji: '✅', name: 'check mark done yes', category: 'Symbols' },
  { emoji: '❌', name: 'cross mark wrong no', category: 'Symbols' },
  { emoji: '⚡', name: 'lightning zap fast', category: 'Symbols' },
  { emoji: '💡', name: 'lightbulb idea', category: 'Symbols' },
  // Celebration & Tech
  { emoji: '🎉', name: 'tada party confetti celebrate', category: 'Objects' },
  { emoji: '🚀', name: 'rocket launch ship', category: 'Objects' },
  { emoji: '🏆', name: 'trophy winner award', category: 'Objects' },
  { emoji: '☕', name: 'coffee tea break', category: 'Objects' },
  { emoji: '💻', name: 'laptop code computer', category: 'Objects' },
  { emoji: '🐛', name: 'bug issue debug', category: 'Objects' },
  { emoji: '📌', name: 'pin pushpin', category: 'Objects' },
  { emoji: '🔔', name: 'bell notification alert', category: 'Objects' },
];

const CATEGORIES = ['All', 'Smileys', 'Gestures', 'Symbols', 'Objects'];

export default function EmojiPickerPopover({ onSelect, onClose, alignRight = false }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    const handleMouseDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return EMOJI_CATALOG.filter((item) => {
      const matchesCat = category === 'All' || item.category === category;
      const matchesQuery = !q || item.name.includes(q) || item.emoji === q;
      return matchesCat && matchesQuery;
    });
  }, [search, category]);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Emoji picker"
      className={`absolute top-full mt-1.5 ${
        alignRight ? 'right-0' : 'left-0'
      } w-64 bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl shadow-2xl p-2.5 z-40`}
    >
      {/* Search Input */}
      <input
        ref={inputRef}
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search emojis..."
        className="w-full px-2.5 py-1.5 mb-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />

      {/* Category Tabs */}
      <div className="flex items-center gap-1 mb-2 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-2 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors ${
              category === cat
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Emoji Grid */}
      {filtered.length === 0 ? (
        <p className="text-center text-slate-500 text-xs py-4">No emojis found</p>
      ) : (
        <div className="grid grid-cols-7 gap-1 max-h-44 overflow-y-auto">
          {filtered.map((item) => (
            <button
              key={item.emoji}
              type="button"
              onClick={() => {
                onSelect(item.emoji);
                onClose();
              }}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-slate-800 text-base transition-transform hover:scale-110"
              title={item.name}
            >
              {item.emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
