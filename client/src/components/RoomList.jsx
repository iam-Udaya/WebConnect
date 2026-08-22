import { useState, useEffect } from 'react';
import api from '../api/axios';
import Avatar from './Avatar';

export default function RoomList({
  rooms = [],
  activeRoomId,
  activeUserId,
  onSelectRoom,
  onSelectUser,
  onRoomCreated,
  onlineUsers = {},
  unreadCounts = {},
}) {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');

  // Password verification modal state
  const [selectedPrivateRoom, setSelectedPrivateRoom] = useState(null);
  const [joinPassword, setJoinPassword] = useState('');
  const [joinError, setJoinError] = useState('');
  const [verifying, setVerifying] = useState(false);

  // Create Room modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({ name: '', description: '', isPrivate: false, password: '' });
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.get('/auth/users')
      .then(({ data }) => setUsers(data))
      .catch(console.error);
  }, []);

  // Collect all online user IDs across room tracking
  const allOnlineUserIds = new Set(
    Object.values(onlineUsers)
      .flat()
      .map((u) => u.userId)
  );

  const filteredRooms = rooms.filter((r) =>
    r.name.toLowerCase().includes(search.toLowerCase())
  );

  const filteredUsers = users.filter((u) =>
    u.username.toLowerCase().includes(search.toLowerCase())
  );

  const handleRoomClick = (room) => {
    const unlocked = JSON.parse(sessionStorage.getItem('unlockedRooms') || '[]');
    if (room.isPrivate && !unlocked.includes(room._id)) {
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

      // Save unlocked state in session
      const unlocked = JSON.parse(sessionStorage.getItem('unlockedRooms') || '[]');
      if (!unlocked.includes(selectedPrivateRoom._id)) {
        sessionStorage.setItem('unlockedRooms', JSON.stringify([...unlocked, selectedPrivateRoom._id]));
      }

      const targetRoom = selectedPrivateRoom;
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

    if (createForm.isPrivate && (!createForm.password || createForm.password.trim().length < 3)) {
      return setCreateError('Private rooms require a password of at least 3 characters');
    }

    setCreating(true);
    try {
      const { data } = await api.post('/rooms', createForm);

      // Auto unlock room for creator
      if (data.isPrivate) {
        const unlocked = JSON.parse(sessionStorage.getItem('unlockedRooms') || '[]');
        sessionStorage.setItem('unlockedRooms', JSON.stringify([...unlocked, data._id]));
      }

      setCreateForm({ name: '', description: '', isPrivate: false, password: '' });
      setShowCreateModal(false);

      if (onRoomCreated) {
        onRoomCreated(data);
      } else {
        onSelectRoom(data);
      }
    } catch (err) {
      setCreateError(err.response?.data?.message || 'Failed to create room');
    } finally {
      setCreating(false);
    }
  };

  return (
    <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col overflow-hidden flex-shrink-0 select-none">
      {/* Create New Room Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <span>➕</span> Create New Room
              </h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            {createError && (
              <div className="mb-4 px-4 py-2.5 bg-red-500/10 border border-red-500/30 rounded-xl text-red-400 text-xs font-medium">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateRoomSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Room Name *</label>
                <input
                  type="text"
                  value={createForm.name}
                  onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
                  required
                  maxLength={30}
                  placeholder="e.g. general, dev-talk, gaming"
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Description <span className="text-slate-500">(optional)</span></label>
                <input
                  type="text"
                  value={createForm.description}
                  onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
                  maxLength={100}
                  placeholder="What's this room about?"
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="modalIsPrivate"
                  checked={createForm.isPrivate}
                  onChange={(e) => setCreateForm((p) => ({ ...p, isPrivate: e.target.checked }))}
                  className="w-4 h-4 rounded bg-slate-800 border-slate-700 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <label htmlFor="modalIsPrivate" className="text-xs text-slate-300 cursor-pointer">
                  Private Room (Password Protected)
                </label>
              </div>

              {createForm.isPrivate && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Room Password *</label>
                  <input
                    type="password"
                    value={createForm.password}
                    onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))}
                    required={createForm.isPrivate}
                    minLength={3}
                    placeholder="Set password for room members"
                    className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2"
                >
                  {creating ? 'Creating...' : 'Create Room'}
                </button>
              </div>
            </form>
          </div>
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

            <form onSubmit={handleVerifyPassword} className="space-y-4">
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

      {/* Search Input */}
      <div className="p-3 border-b border-slate-800">
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search rooms or users..."
            className="w-full pl-8 pr-3 py-1.5 bg-slate-800/80 border border-slate-700/70 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          <svg
            className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-2 space-y-4">
        {/* Rooms Section */}
        <div>
          <div className="px-4 py-1.5 flex items-center justify-between">
            <h2 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Rooms ({filteredRooms.length})
            </h2>
            <button
              onClick={() => { setShowCreateModal(true); setCreateError(''); }}
              className="text-indigo-400 hover:text-indigo-300 text-xs font-semibold flex items-center gap-1 hover:bg-indigo-500/10 px-2 py-0.5 rounded transition-colors"
              title="Create another room"
            >
              <span>+</span> New
            </button>
          </div>
          <div className="space-y-0.5 mt-1">
            {filteredRooms.length === 0 ? (
              <p className="px-4 py-2 text-slate-500 text-xs italic">No rooms found</p>
            ) : (
              filteredRooms.map((room) => {
                const isActive = room._id === activeRoomId;
                const usersInRoom = onlineUsers[room._id]?.length || 0;
                const unread = unreadCounts[room._id] || 0;

                return (
                  <button
                    key={room._id}
                    onClick={() => handleRoomClick(room)}
                    className={`w-full text-left px-4 py-2 flex items-center justify-between transition-all duration-150 group relative ${
                      isActive
                        ? 'bg-indigo-600/20 text-indigo-300 font-semibold border-r-2 border-indigo-500'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-slate-500 group-hover:text-slate-300 text-sm">
                        {room.isPrivate ? '🔒' : '#'}
                      </span>
                      <span className="text-xs truncate">{room.name}</span>
                    </div>

                    {unread > 0 && !isActive ? (
                      <span className="flex-shrink-0 text-[10px] bg-red-500 text-white px-1.5 py-0.5 rounded-full font-bold min-w-[18px] text-center shadow-sm shadow-red-500/40 animate-pulse">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    ) : usersInRoom > 0 ? (
                      <span className="flex-shrink-0 text-[10px] bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 px-1.5 py-0.5 rounded-full font-medium">
                        {usersInRoom}
                      </span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Direct Messages Section */}
        <div>
          <div className="px-4 py-1.5 flex items-center justify-between">
            <h2 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Direct Messages ({filteredUsers.length})
            </h2>
          </div>
          <div className="space-y-0.5 mt-1">
            {filteredUsers.length === 0 ? (
              <p className="px-4 py-2 text-slate-500 text-xs italic">No users found</p>
            ) : (
              filteredUsers.map((u) => {
                const isOnline = allOnlineUserIds.has(u._id);
                const isActive = u._id === activeUserId;
                const unread = unreadCounts[u._id] || 0;

                return (
                  <button
                    key={u._id}
                    onClick={() => onSelectUser && onSelectUser(u)}
                    className={`w-full text-left px-4 py-2 flex items-center justify-between transition-all duration-150 group ${
                      isActive
                        ? 'bg-indigo-600/20 text-indigo-300 font-semibold border-r-2 border-indigo-500'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="relative flex-shrink-0">
                        <Avatar user={u} size="xs" />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-slate-900 ${
                            isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                      </div>
                      <span className="text-xs truncate">{u.username}</span>
                    </div>

                    {unread > 0 && !isActive ? (
                      <span className="text-[10px] bg-red-500 text-white px-1.5 py-0.5 rounded-full font-bold min-w-[18px] text-center shadow-sm shadow-red-500/40 animate-pulse">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-500 font-normal">
                        {isOnline ? 'online' : 'offline'}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
