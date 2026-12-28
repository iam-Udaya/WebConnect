import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useNavigate } from 'react-router-dom';
import { isSoundEnabled, setSoundEnabled } from '../utils/sounds';
import Logo from './Logo';
import Avatar from './Avatar';

const THEME_OPTIONS = [
  { id: 'light', icon: '☀️', label: 'Light' },
  { id: 'dark', icon: '🌙', label: 'Dark' },
  { id: 'system', icon: '💻', label: 'System' },
];

export default function Navbar({ roomName, onToggleSidebar }) {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const navigate = useNavigate();

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <nav className="h-16 bg-slate-900/80 backdrop-blur-xl border-b border-slate-700/50 flex items-center justify-between px-4 md:px-6 sticky top-0 z-50">
      {/* Left: Mobile Toggle + Logo + Room */}
      <div className="flex items-center gap-2 md:gap-3">
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="md:hidden text-slate-400 hover:text-white p-1.5 -ml-1 rounded-lg hover:bg-slate-800 transition-colors"
            aria-label="Toggle channels sidebar"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
        )}
        <button
          onClick={() => navigate('/lobby')}
          className="flex items-center gap-2 hover:opacity-90 transition-opacity focus:outline-none"
        >
          <Logo size="md" />
        </button>
        {roomName && (
          <>
            <span className="text-slate-600">/</span>
            <span className="text-slate-300 font-medium text-sm truncate max-w-[150px]">
              # {roomName}
            </span>
          </>
        )}
      </div>

      {/* Right: Sound + Theme Toggle + User + Logout */}
      <div className="flex items-center gap-2 md:gap-3">
        {/* Sound Effects Toggle */}
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={soundOn}
          title={soundOn ? 'Mute chat sound effects' : 'Enable chat sound effects'}
          className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
            soundOn
              ? 'bg-slate-800/80 border-slate-700/70 text-slate-200 hover:bg-slate-700/70'
              : 'bg-slate-800/40 border-slate-700/50 text-slate-500 hover:text-slate-300'
          }`}
        >
          {soundOn ? '🔊' : '🔇'}
        </button>

        {/* Light / Dark / System Theme Switch */}
        <div
          role="group"
          aria-label="Theme preference"
          className="flex items-center bg-slate-800/80 border border-slate-700/70 rounded-xl p-0.5"
        >
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTheme(opt.id)}
              aria-pressed={theme === opt.id}
              title={`Theme: ${opt.label}`}
              className={`px-2 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1 ${
                theme === opt.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{opt.icon}</span>
              <span className="hidden lg:inline">{opt.label}</span>
            </button>
          ))}
        </div>

        <button
          onClick={() => navigate('/profile')}
          className="flex items-center gap-2 hover:bg-slate-800/60 px-2 py-1 rounded-lg transition-colors"
        >
          <Avatar user={user} size="md" />
          <span className="text-slate-300 text-sm font-medium hidden sm:block">{user?.username}</span>
        </button>
        <button
          onClick={handleLogout}
          className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-slate-400 hover:text-white hover:bg-slate-700/50 rounded-lg transition-all duration-200"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          <span className="hidden sm:block">Logout</span>
        </button>
      </div>
    </nav>
  );
}

