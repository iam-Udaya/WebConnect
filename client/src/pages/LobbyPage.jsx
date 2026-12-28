import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api from '../api/axios';

export default function LobbyPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', isPrivate: false, password: '' });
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
    if (!lockedRoomId || rooms.length === 0) return;
    const locked = rooms.find((r) => r._id === lockedRoomId);
    if (locked && locked.isPrivate && !locked.hasAccess) {
      setSelectedPrivateRoom(locked);
      setJoinPassword('');
      setJoinError(accessNotice || '');
    }
    // Consume the redirect state so a refresh does not reopen the prompt.
    navigate('/lobby', { replace: true, state: null });
  }, [lockedRoomId, accessNotice, rooms, navigate]);

  const fetchRooms = async () => {
    try {
      const { data } = await api.get('/rooms');
      setRooms(data);
    } catch {
      setError('Failed to load rooms');
    } finally {
      setLoading(false);
    }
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

      setForm({ name: '', description: '', isPrivate: false, password: '' });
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
      navigate(`/chat/${targetRoom._id}`, { state: { room: targetRoom } });
    } catch (err) {
      setJoinError(err.response?.data?.message || 'Incorrect room password. Please try again.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950/30 to-slate-900 flex flex-col select-none">
      <Navbar />

      <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">Chat Rooms</h1>
            <p className="text-slate-400 text-sm mt-1">Explore public topics or create a password-protected private room</p>
          </div>
          <button
            onClick={() => { setShowForm(!showForm); setError(''); }}
            className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-all duration-200 shadow-lg shadow-indigo-600/25"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            New Room
          </button>
        </div>

        {/* Create Room Form */}
        {showForm && (
          <div className="mb-6 bg-slate-800/80 backdrop-blur-xl border border-slate-700/60 rounded-2xl p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-white mb-4">Create a New Room</h2>
            {error && (
              <div className="mb-4 px-4 py-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-400 text-sm">
                {error}
              </div>
            )}
            <form onSubmit={handleCreateRoom} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">Room Name *</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    required
                    maxLength={30}
                    placeholder="e.g. general, dev-talk, gaming"
                    className="w-full px-4 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">Description <span className="text-slate-500">(optional)</span></label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    maxLength={100}
                    placeholder="What's this room about?"
                    className="w-full px-4 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center gap-6 pt-2">
                <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.isPrivate}
                    onChange={(e) => setForm((p) => ({ ...p, isPrivate: e.target.checked }))}
                    className="w-4 h-4 rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Private Room (Password Protected)</span>
                </label>
              </div>

              {form.isPrivate && (
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">Room Password *</label>
                  <input
                    type="password"
                    value={form.password}
                    onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                    required={form.isPrivate}
                    minLength={8}
                    placeholder="Set a password for members to join"
                    className="w-full px-4 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                  />
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  disabled={creating}
                  className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-all duration-200"
                >
                  {creating ? 'Creating...' : 'Create Room'}
                </button>
                <button
                  type="button"
                  onClick={() => { setShowForm(false); setError(''); }}
                  className="px-6 py-2.5 bg-slate-700 hover:bg-slate-600 text-slate-300 text-sm font-semibold rounded-xl transition-all duration-200"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Private Room Password Modal */}
        {selectedPrivateRoom && (
          <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-lg">
                  🔒
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">Private Room</h3>
                  <p className="text-slate-400 text-xs">Enter password to join #{selectedPrivateRoom.name}</p>
                </div>
              </div>

              {joinError && (
                <div className="mb-4 px-4 py-2.5 bg-red-500/10 border border-red-500/30 rounded-xl text-red-400 text-xs font-medium">
                  {joinError}
                </div>
              )}

              <form onSubmit={handleJoinPrivateRoom} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Room Password</label>
                  <input
                    type="password"
                    value={joinPassword}
                    onChange={(e) => setJoinPassword(e.target.value)}
                    placeholder="Enter password"
                    required
                    className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedPrivateRoom(null)}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-xl"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={verifying}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2"
                  >
                    {verifying ? 'Verifying...' : 'Unlock Room'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Room Grid */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : rooms.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-6xl mb-4">🏠</div>
            <p className="text-slate-400 font-medium text-lg">No rooms yet</p>
            <p className="text-slate-600 text-sm mt-1">Create the first room to get started!</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {rooms.map((room) => (
              <button
                key={room._id}
                onClick={() => handleRoomClick(room)}
                className="group text-left bg-slate-800/50 hover:bg-slate-800/80 border border-slate-700/50 hover:border-indigo-500/40 rounded-2xl p-5 transition-all duration-200 hover:shadow-lg hover:shadow-indigo-500/10 relative overflow-hidden"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 flex-shrink-0 group-hover:bg-indigo-600/30 transition-colors font-bold text-base">
                    {room.isPrivate ? '🔒' : '#'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-white truncate group-hover:text-indigo-300 transition-colors">
                        {room.name}
                      </h3>
                      {room.isPrivate && (
                        <span className="text-[10px] bg-amber-500/10 text-amber-400 border border-amber-500/30 px-1.5 py-0.5 rounded-full font-medium flex items-center gap-1">
                          🔒 Private
                        </span>
                      )}
                    </div>
                    {room.description ? (
                      <p className="text-slate-400 text-xs mt-1 line-clamp-2">{room.description}</p>
                    ) : (
                      <p className="text-slate-500 text-xs mt-1 italic">No description</p>
                    )}
                    <p className="text-slate-500 text-[11px] mt-3 flex items-center justify-between">
                      <span>by {room.createdBy?.username || 'unknown'}</span>
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
