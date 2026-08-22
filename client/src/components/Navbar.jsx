import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import Logo from './Logo';
import Avatar from './Avatar';

export default function Navbar({ roomName }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <nav className="h-16 bg-slate-900/80 backdrop-blur-xl border-b border-slate-700/50 flex items-center justify-between px-4 md:px-6 sticky top-0 z-50">
      {/* Left: Logo + Room */}
      <div className="flex items-center gap-3">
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

      {/* Right: User + Logout */}
      <div className="flex items-center gap-3">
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

