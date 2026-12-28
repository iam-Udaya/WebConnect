import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Modal from '../components/Modal';
import Icon from '../components/Icon';
import { Field, FormError, PasswordField, Spinner } from '../components/AuthLayout';
import api from '../api/axios';
import { btn, input as inputCls, pill, alert } from '../ui/styles';

const EMPTY_FORM = { name: '', description: '', isPrivate: false, password: '' };

function RoomCard({ room, onOpen }) {
  const locked = room.isPrivate && !room.hasAccess;
  return (
    <article className="group flex flex-col gap-gutter-md p-gutter-lg rounded-md bg-surface-container/80 border border-outline-variant/60 hover:border-brand-indigo/50 hover:bg-surface-container transition-colors duration-state-change">
      <div className="flex items-center justify-between gap-gutter-sm">
        <h2 className="flex items-center gap-gutter-sm min-w-0 text-title-md text-on-surface">
          <Icon name={room.isPrivate ? 'lock' : 'hash'} className="w-[18px] h-[18px] text-brand-indigo" />
          <span className="truncate">{room.name}</span>
        </h2>
        {room.onlineCount > 0 ? (
          <span className={pill.online}>
            <span className="w-1.5 h-1.5 rounded-full bg-online" aria-hidden="true" />
            {room.onlineCount} online
          </span>
        ) : room.isPrivate ? (
          <span className={pill.neutral}>Private</span>
        ) : null}
      </div>
      <p className={`text-body-sm line-clamp-2 min-h-9 ${room.description ? 'text-on-surface-variant' : 'text-on-surface-variant/60 italic'}`}>
        {room.description || 'No description'}
      </p>
      <div className="mt-auto pt-gutter-sm border-t border-outline-variant/50 flex items-center justify-between gap-gutter-sm">
        <span className="text-label-md text-on-surface-variant truncate">Created by @{room.createdBy?.username || 'unknown'}</span>
        {locked ? (
          <button type="button" onClick={() => onOpen(room)} className={btn.secondary} aria-label={`Enter password for ${room.name}`}>
            <Icon name="lock" className="w-3.5 h-3.5" />
            Enter password
          </button>
        ) : (
          <button type="button" onClick={() => onOpen(room)} className={btn.primarySm} aria-label={`Join ${room.name}`}>
            Join
          </button>
        )}
      </div>
    </article>
  );
}

export default function LobbyPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');

  // Password prompt state for private rooms
  const [selectedPrivateRoom, setSelectedPrivateRoom] = useState(null);
  const [joinPassword, setJoinPassword] = useState('');
  const [joinError, setJoinError] = useState('');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    fetchRooms();
  }, []);

  // Redirected here because the server refused a private room: open its password prompt.
  const lockedRoomId = location.state?.lockedRoomId;
  const accessNotice = location.state?.accessNotice;
  useEffect(() => {
    if (accessNotice) setNotice(accessNotice);
    if (!lockedRoomId || rooms.length === 0) return;
    const locked = rooms.find((r) => r._id === lockedRoomId);
    if (locked && locked.isPrivate && !locked.hasAccess) {
      setSelectedPrivateRoom(locked);
      setJoinPassword('');
      setJoinError('');
    }
    // Consume the redirect state so a refresh does not reopen the prompt.
    navigate('/lobby', { replace: true, state: null });
  }, [lockedRoomId, accessNotice, rooms, navigate]);

  const fetchRooms = async () => {
    try {
      const { data } = await api.get('/rooms');
      setRooms(data);
    } catch {
      setLoadError('Could not load rooms. Check your connection and refresh.');
    } finally {
      setLoading(false);
    }
  };

  const visibleRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) => r.name.toLowerCase().includes(q) || (r.description || '').toLowerCase().includes(q));
  }, [rooms, query]);

  const closeForm = () => {
    setShowForm(false);
    setError('');
  };

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    setError('');
    if (form.isPrivate && (!form.password || form.password.trim().length < 8)) {
      return setError('Private rooms require a password of at least 8 characters');
    }
    setCreating(true);
    try {
      const { data } = await api.post('/rooms', form);
      setRooms((prev) => [data, ...prev]);
      setForm(EMPTY_FORM);
      setShowForm(false);
      navigate(`/chat/${data._id}`, { state: { room: data } });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create room');
    } finally {
      setCreating(false);
    }
  };

  const handleRoomClick = (room) => {
    // Access is decided by the server (room.hasAccess); this only picks the UI path.
    if (room.isPrivate && !room.hasAccess) {
      setSelectedPrivateRoom(room);
      setJoinPassword('');
      setJoinError('');
    } else {
      navigate(`/chat/${room._id}`, { state: { room } });
    }
  };

  const handleJoinPrivateRoom = async (e) => {
    e.preventDefault();
    if (!joinPassword) return setJoinError('Password is required');
    setVerifying(true);
    setJoinError('');
    try {
      await api.post(`/rooms/${selectedPrivateRoom._id}/verify`, { password: joinPassword });
      const targetRoom = { ...selectedPrivateRoom, hasAccess: true };
      setRooms((prev) => prev.map((r) => (r._id === targetRoom._id ? targetRoom : r)));
      setSelectedPrivateRoom(null);
      setNotice('');
      navigate(`/chat/${targetRoom._id}`, { state: { room: targetRoom } });
    } catch (err) {
      setJoinError(err.response?.data?.message || 'Incorrect room password. Please try again.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <Navbar />

      {notice && (
        <div role="status" className="bg-warning-container/90 border-b border-warning/40 px-gutter-lg md:px-gutter-xl py-2 flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm text-on-warning-container text-body-sm">
            <Icon name="alert-triangle" className="w-[18px] h-[18px] text-warning" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice" className="text-on-warning-container/80 hover:text-on-warning-container cursor-pointer">
            <Icon name="x" className="w-[18px] h-[18px]" />
          </button>
        </div>
      )}

      <main className="flex-1 w-full max-w-6xl mx-auto px-gutter-lg md:px-gutter-xl py-gutter-xl flex flex-col gap-gutter-xl">
        <div className="flex flex-wrap items-center justify-between gap-gutter-lg">
          <div>
            <h1 className="text-display-lg-mobile md:text-headline-lg text-on-surface">Rooms</h1>
            <p className="text-body-sm text-on-surface-variant mt-0.5">Join an active channel or create a new space for your team.</p>
          </div>
          <div className="flex items-center gap-gutter-md w-full sm:w-auto">
            <label className="relative flex-1 sm:w-64">
              <span className="sr-only">Search rooms</span>
              <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search rooms…" className={`${inputCls} pl-9`} />
            </label>
            <button type="button" onClick={() => { setShowForm(true); setError(''); }} className={btn.primary}>
              <Icon name="plus" className="w-4 h-4" />
              <span>Create room</span>
            </button>
          </div>
        </div>

        {loadError && (
          <div role="alert" className={alert.error}>
            <Icon name="alert-circle" className="w-[18px] h-[18px] text-danger" />
            {loadError}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-lg" aria-busy="true" aria-label="Loading rooms">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[150px] rounded-md bg-surface-container/60 border border-outline-variant/40 animate-pulse" />
            ))}
          </div>
        ) : visibleRooms.length === 0 ? (
          <div className="flex flex-col items-center text-center gap-gutter-sm py-section">
            <div className="w-12 h-12 rounded-md bg-surface-container flex items-center justify-center text-on-surface-variant">
              <Icon name={query ? 'search' : 'hash'} className="w-6 h-6" />
            </div>
            <p className="text-title-md text-on-surface">{query ? 'No rooms match your search' : 'No rooms yet'}</p>
            <p className="text-body-sm text-on-surface-variant">{query ? 'Try a different name, or create the room yourself.' : 'Create the first room to get started.'}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-lg">
            {visibleRooms.map((room) => (
              <RoomCard key={room._id} room={room} onOpen={handleRoomClick} />
            ))}
          </div>
        )}
      </main>

      {showForm && (
        <Modal title="Create room" description="Public rooms are open to everyone. Private rooms need a password." icon="plus" onClose={closeForm}>
          <FormError>{error}</FormError>
          <form onSubmit={handleCreateRoom} className="flex flex-col gap-gutter-md">
            <Field
              id="room-name"
              label="Room name"
              type="text"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              required
              maxLength={30}
              placeholder="e.g. general, dev-talk, gaming"
            />
            <Field
              id="room-description"
              label="Description (optional)"
              type="text"
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              maxLength={100}
              placeholder="What's this room about?"
            />
            <label className="flex items-center gap-gutter-sm cursor-pointer text-body-md text-on-surface">
              <input
                type="checkbox"
                checked={form.isPrivate}
                onChange={(e) => setForm((p) => ({ ...p, isPrivate: e.target.checked }))}
                className="w-4 h-4 rounded-sm accent-[var(--color-brand-indigo)]"
              />
              <span>Private room (password protected)</span>
            </label>
            {form.isPrivate && (
              <PasswordField
                id="room-password"
                label="Room password"
                value={form.password}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="At least 8 characters"
              />
            )}
            <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
              <button type="button" onClick={closeForm} className={btn.ghost}>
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
        <Modal
          title="Private room"
          description={`Enter the password to join #${selectedPrivateRoom.name}`}
          icon="lock"
          iconTone="warning"
          onClose={() => setSelectedPrivateRoom(null)}
        >
          <FormError>{joinError}</FormError>
          <form onSubmit={handleJoinPrivateRoom} className="flex flex-col gap-gutter-md">
            <PasswordField
              id="join-password"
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
    </div>
  );
}
