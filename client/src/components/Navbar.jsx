import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Logo from './Logo';
import Avatar from './Avatar';
import Icon from './Icon';
import ThemeMenu from './ThemeMenu';
import SoundToggle from './SoundToggle';

export default function Navbar({ roomName }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <nav className="h-14 sticky top-0 z-40 flex items-center justify-between gap-gutter-sm px-gutter-lg sm:px-gutter-xl bg-surface-container/80 backdrop-blur-md border-b border-outline-variant/60">
      <div className="flex items-center gap-gutter-md min-w-0">
        <button
          type="button"
          onClick={() => navigate('/lobby')}
          className="rounded hover:opacity-90 transition-opacity cursor-pointer"
          aria-label="WebConnect home"
        >
          <Logo size="md" />
        </button>
        {roomName && <span className="text-body-md text-on-surface-variant truncate"># {roomName}</span>}
      </div>

      <div className="flex items-center gap-1 sm:gap-gutter-sm shrink-0">
        <ThemeMenu />
        <SoundToggle />
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="ml-gutter-xs rounded-full cursor-pointer hover:ring-2 hover:ring-brand-indigo/50 transition-shadow"
          title="Profile settings"
        >
          <Avatar user={user} size="md" online />
          <span className="sr-only">{user?.username}</span>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          aria-label="Logout"
          title="Logout"
          className="inline-flex items-center gap-1.5 h-8 px-gutter-md rounded text-label-md text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors duration-state-change cursor-pointer"
        >
          <Icon name="logout" className="w-4 h-4" />
          <span className="hidden sm:inline">Logout</span>
        </button>
      </div>
    </nav>
  );
}
