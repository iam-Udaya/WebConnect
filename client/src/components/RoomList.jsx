import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';
import Icon from './Icon';
import Logo from './Logo';
import Modal from './Modal';
import ThemeMenu from './ThemeMenu';
import SoundToggle from './SoundToggle';
import { Field, FormError, PasswordField, Spinner } from './AuthLayout';
import { btn, unreadBadge } from '../ui/styles';

const EMPTY_FORM = { name: '', description: '', isPrivate: false, password: '' };

const itemClass = (active) =>
  `relative w-full flex items-center gap-gutter-sm px-gutter-sm py-1.5 rounded text-left text-body-md transition-colors duration-state-change cursor-pointer ${
    active
      ? 'bg-surface-container text-on-surface font-medium after:absolute after:right-0 after:top-1 after:bottom-1 after:w-0.5 after:rounded-full after:bg-brand-indigo'
      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container/60'
  }`;

const countLabel = (n) => (n > 99 ? '99+' : n);

function SectionHeader({ children, action }) {
  return (
    <div className="px-gutter-lg pt-gutter-lg pb-gutter-xs flex items-center justify-between">
      <h2 className="text-label-sm uppercase tracking-wider text-on-surface-variant">{children}</h2>
      {action}
    </div>
  );
}

export default function RoomList({
  rooms = [],
  activeRoomId,
  activeUserId,
  onSelectRoom,
  onSelectUser,
  onRoomCreated,
  onlineUsers = {},
  unreadCounts = {},
  connectionStatus = 'connected',
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');

  const [selectedPrivateRoom, setSelectedPrivateRoom] = useState(null);
  const [joinPassword, setJoinPassword] = useState('');
  const [joinError, setJoinError] = useState('');
  const [verifying, setVerifying] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_FORM);
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.get('/auth/users').then(({ data }) => setUsers(data)).catch(console.error);
  }, []);

  const allOnlineUserIds = new Set(Object.values(onlineUsers).flat().map((u) => u.userId));
  const q = search.trim().toLowerCase();
  const filteredRooms = rooms.filter((r) => r.name.toLowerCase().includes(q));
  const filteredUsers = users.filter((u) => u.username.toLowerCase().includes(q));

  const handleRoomClick = (room) => {
    // Access is decided by the server (room.hasAccess); this only picks the UI path.
    if (room.isPrivate && !room.hasAccess) {
      setSelectedPrivateRoom(room);
      setJoinPassword('');
      setJoinError('');
    } else {
      onSelectRoom(room);
    }
  };

  const handleVerifyPassword = async (e) => {
    e.preventDefault();
    if (!joinPassword) return setJoinError('Password is required');
    setVerifying(true);
    setJoinError('');
    try {
      await api.post(`/rooms/${selectedPrivateRoom._id}/verify`, { password: joinPassword });
      const targetRoom = { ...selectedPrivateRoom, hasAccess: true };
      setSelectedPrivateRoom(null);
      onSelectRoom(targetRoom);
    } catch (err) {
      setJoinError(err.response?.data?.message || 'Incorrect room password');
    } finally {
      setVerifying(false);
    }
  };

  const handleCreateRoomSubmit = async (e) => {
    e.preventDefault();
    setCreateError('');
    if (createForm.isPrivate && (!createForm.password || createForm.password.trim().length < 8)) {
      return setCreateError('Private rooms require a password of at least 8 characters');
    }
    setCreating(true);
    try {
      const { data } = await api.post('/rooms', createForm);
      setCreateForm(EMPTY_FORM);
      setShowCreateModal(false);
      if (onRoomCreated) onRoomCreated(data);
      else onSelectRoom(data);
    } catch (err) {
      setCreateError(err.response?.data?.message || 'Failed to create room');
    } finally {
      setCreating(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const status = {
    connected: { text: 'Online', cls: 'text-online' },
    connecting: { text: 'Connecting…', cls: 'text-warning' },
    reconnecting: { text: 'Reconnecting…', cls: 'text-warning' },
    offline: { text: 'Offline', cls: 'text-on-surface-variant' },
  }[connectionStatus] || { text: 'Online', cls: 'text-online' };

  return (
    <aside className="w-[280px] h-full bg-surface-low border-r border-outline-variant/60 flex flex-col overflow-hidden shrink-0">
      {/* Brand */}
      <div className="h-14 shrink-0 px-gutter-lg flex items-center justify-between border-b border-outline-variant/60">
        <Logo size="sm" />
        <div className="flex items-center">
          <ThemeMenu compact />
          <button type="button" onClick={() => navigate('/lobby')} className={btn.icon} title="All rooms" aria-label="All rooms">
            <Icon name="grid" className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="px-gutter-md pt-gutter-md">
        <label className="relative block">
          <span className="sr-only">Search rooms or users</span>
          <Icon name="search" className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search rooms or users…"
            className="w-full pl-8 pr-gutter-sm py-1.5 rounded bg-surface-lowest/80 border border-outline-variant/70 text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-brand-indigo focus:ring-2 focus:ring-brand-indigo/30 transition-colors duration-state-change"
          />
        </label>
      </div>

      <nav className="flex-1 overflow-y-auto pb-gutter-md" aria-label="Rooms and direct messages">
        <SectionHeader
          action={
            <button
              type="button"
              onClick={() => {
                setShowCreateModal(true);
                setCreateError('');
              }}
              className="inline-flex items-center justify-center w-6 h-6 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
              title="Create room"
              aria-label="Create room"
            >
              <Icon name="plus" className="w-4 h-4" />
            </button>
          }
        >
          Rooms
        </SectionHeader>
        <div className="px-gutter-sm flex flex-col gap-0.5">
          {filteredRooms.length === 0 ? (
            <p className="px-gutter-sm py-1.5 text-body-sm text-on-surface-variant italic">No rooms found</p>
          ) : (
            filteredRooms.map((room) => {
              const isActive = room._id === activeRoomId;
              const usersInRoom = onlineUsers[room._id]?.length || 0;
              const unread = unreadCounts[room._id] || 0;
              return (
                <button key={room._id} type="button" onClick={() => handleRoomClick(room)} className={itemClass(isActive)} aria-current={isActive ? 'page' : undefined}>
                  <Icon name={room.isPrivate ? 'lock' : 'hash'} className={`w-4 h-4 ${isActive ? 'text-brand-indigo' : 'text-on-surface-variant'}`} />
                  <span className="flex-1 truncate">{room.name}</span>
                  {unread > 0 && !isActive ? (
                    <span className={unreadBadge} aria-label={`${unread} unread`}>
                      {countLabel(unread)}
                    </span>
                  ) : usersInRoom > 0 ? (
                    <span className="min-w-5 h-5 px-1.5 rounded-full bg-primary-container text-on-primary-container text-label-sm tabular-nums inline-flex items-center justify-center" title={`${usersInRoom} online`}>
                      {usersInRoom}
                    </span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>

        <div className="mt-gutter-md border-t border-outline-variant/60" />
        <SectionHeader>Direct messages</SectionHeader>
        <div className="px-gutter-sm flex flex-col gap-0.5">
          {filteredUsers.length === 0 ? (
            <p className="px-gutter-sm py-1.5 text-body-sm text-on-surface-variant italic">No users found</p>
          ) : (
            filteredUsers.map((u) => {
              const isOnline = allOnlineUserIds.has(u._id);
              const isActive = u._id === activeUserId;
              const unread = unreadCounts[u._id] || 0;
              return (
                <button key={u._id} type="button" onClick={() => onSelectUser && onSelectUser(u)} className={itemClass(isActive)} aria-current={isActive ? 'page' : undefined}>
                  <Avatar user={u} size="sm" online={isOnline} />
                  <span className="flex-1 truncate">{u.username}</span>
                  <span className="sr-only">{isOnline ? 'online' : 'offline'}</span>
                  {unread > 0 && !isActive && (
                    <span className={unreadBadge} aria-label={`${unread} unread`}>
                      {countLabel(unread)}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </nav>

      {/* Current user */}
      <div className="shrink-0 h-14 px-gutter-md flex items-center gap-gutter-sm border-t border-outline-variant/60">
        <button type="button" onClick={() => navigate('/profile')} className="flex-1 min-w-0 flex items-center gap-gutter-sm rounded p-1 -m-1 hover:bg-surface-container cursor-pointer text-left" title="Profile settings">
          <Avatar user={user} size="md" online={connectionStatus === 'connected'} />
          <span className="min-w-0">
            <span className="block text-label-md text-on-surface truncate">{user?.username}</span>
            <span className={`block text-label-sm ${status.cls}`}>{status.text}</span>
          </span>
        </button>
        <SoundToggle />
        <button type="button" onClick={handleLogout} className={btn.icon} title="Logout" aria-label="Logout">
          <Icon name="logout" className="w-[18px] h-[18px]" />
        </button>
      </div>

      {showCreateModal && (
        <Modal title="Create room" description="Public rooms are open to everyone. Private rooms need a password." icon="plus" onClose={() => setShowCreateModal(false)}>
          <FormError>{createError}</FormError>
          <form onSubmit={handleCreateRoomSubmit} className="flex flex-col gap-gutter-md">
            <Field
              id="sidebar-room-name"
              label="Room name"
              type="text"
              value={createForm.name}
              onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
              required
              maxLength={30}
              placeholder="e.g. general, dev-talk, gaming"
            />
            <Field
              id="sidebar-room-description"
              label="Description (optional)"
              type="text"
              value={createForm.description}
              onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
              maxLength={100}
              placeholder="What's this room about?"
            />
            <label className="flex items-center gap-gutter-sm cursor-pointer text-body-md text-on-surface">
              <input
                type="checkbox"
                checked={createForm.isPrivate}
                onChange={(e) => setCreateForm((p) => ({ ...p, isPrivate: e.target.checked }))}
                className="w-4 h-4 rounded-sm accent-[var(--color-brand-indigo)]"
              />
              Private room (password protected)
            </label>
            {createForm.isPrivate && (
              <PasswordField
                id="sidebar-room-password"
                label="Room password"
                value={createForm.password}
                onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="At least 8 characters"
              />
            )}
            <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
              <button type="button" onClick={() => setShowCreateModal(false)} className={btn.ghost}>
                Cancel
              </button>
              <button type="submit" disabled={creating} className={btn.primarySm}>
                {creating && <Spinner className="h-3.5 w-3.5" />}
                {creating ? 'Creating…' : 'Create room'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {selectedPrivateRoom && (
        <Modal title="Private room" description={`Enter the password to join #${selectedPrivateRoom.name}`} icon="lock" iconTone="warning" onClose={() => setSelectedPrivateRoom(null)}>
          <FormError>{joinError}</FormError>
          <form onSubmit={handleVerifyPassword} className="flex flex-col gap-gutter-md">
            <PasswordField
              id="sidebar-join-password"
              label="Room password"
              value={joinPassword}
              onChange={(e) => setJoinPassword(e.target.value)}
              placeholder="Enter password"
              autoComplete="current-password"
              required
            />
            <div className="flex justify-end gap-gutter-sm">
              <button type="button" onClick={() => setSelectedPrivateRoom(null)} className={btn.ghost}>
                Cancel
              </button>
              <button type="submit" disabled={verifying} className={btn.primarySm}>
                {verifying && <Spinner className="h-3.5 w-3.5" />}
                {verifying ? 'Verifying…' : 'Unlock room'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </aside>
  );
}
