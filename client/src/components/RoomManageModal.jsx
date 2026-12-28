import { useState, useEffect, useMemo } from 'react';
import api from '../api/axios';
import Avatar from './Avatar';

export default function RoomManageModal({
  room,
  currentUser,
  onlineUsers = [],
  initialTab = 'members',
  onClose,
  onRoomUpdated,
  onRoomDeleted,
  onLeaveRoom,
}) {
  const [tab, setTab] = useState(initialTab);
  const [members, setMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(true);

  const creatorId = room?.createdBy?._id || room?.createdBy;
  const isCreator = creatorId && currentUser?._id && creatorId === currentUser._id;

  // Edit form state
  const [name, setName] = useState(room?.name || '');
  const [description, setDescription] = useState(room?.description || '');
  const [isPrivate, setIsPrivate] = useState(Boolean(room?.isPrivate));
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!room?._id) return;
    setLoadingMembers(true);
    api
      .get(`/rooms/${room._id}/members`)
      .then(({ data }) => setMembers(data || []))
      .catch(console.error)
      .finally(() => setLoadingMembers(false));
  }, [room?._id]);

  // Merge DB members with currently online users in the room
  const mergedMembers = useMemo(() => {
    const onlineIds = new Set(onlineUsers.map((u) => u.userId));
    const map = new Map();

    members.forEach((m) => {
      map.set(m._id, {
        ...m,
        isOnline: onlineIds.has(m._id),
      });
    });

    onlineUsers.forEach((ou) => {
      if (!map.has(ou.userId)) {
        map.set(ou.userId, {
          _id: ou.userId,
          username: ou.username,
          avatar: ou.avatar || '',
          role: ou.userId === creatorId ? 'Creator' : 'Member',
          isOnline: true,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.role === 'Creator' && b.role !== 'Creator') return -1;
      if (b.role === 'Creator' && a.role !== 'Creator') return 1;
      return Number(b.isOnline) - Number(a.isOnline);
    });
  }, [members, onlineUsers, creatorId]);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Room name is required');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        isPrivate,
      };
      if (isPrivate && password.trim()) {
        payload.password = password.trim();
      }
      const { data } = await api.put(`/rooms/${room._id}`, payload);
      if (onRoomUpdated) onRoomUpdated(data);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update room');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    setError('');
    try {
      await api.delete(`/rooms/${room._id}`);
      if (onRoomDeleted) onRoomDeleted(room._id);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete room');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-white font-semibold text-base flex items-center gap-2">
              <span className="text-indigo-400">#</span>
              <span>{room?.name}</span>
            </h3>
            <p className="text-slate-400 text-xs mt-0.5">Room Members & Management</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white text-sm px-2 py-1 rounded-lg hover:bg-slate-800"
          >
            ✕
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-800 px-5 gap-4 bg-slate-900/50">
          <button
            type="button"
            onClick={() => setTab('members')}
            className={`py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'members'
                ? 'border-indigo-500 text-indigo-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Members ({mergedMembers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'settings'
                ? 'border-indigo-500 text-indigo-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {isCreator ? 'Room Settings' : 'Room Options'}
          </button>
        </div>

        {/* Content */}
        <div className="p-5 max-h-[65vh] overflow-y-auto">
          {tab === 'members' ? (
            loadingMembers ? (
              <div className="py-8 flex justify-center">
                <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : (
              <div className="space-y-2.5">
                {mergedMembers.map((m) => (
                  <div
                    key={m._id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative">
                        <Avatar user={m} size="sm" />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-900 ${
                            m.isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-200 truncate">
                          {m.username}{' '}
                          {m._id === currentUser?._id && (
                            <span className="text-[10px] text-slate-400">(you)</span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {m.isOnline ? 'Online now' : 'Offline'}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        m.role === 'Creator'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : 'bg-slate-700/70 text-slate-300 border border-slate-600/50'
                      }`}
                    >
                      {m.role}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-5">
              {error && (
                <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
                  {error}
                </div>
              )}

              {isCreator && (
                <form onSubmit={handleSave} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Room Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={30}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      maxLength={100}
                      placeholder="What is this room about?"
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isPrivate}
                      onChange={(e) => setIsPrivate(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-800 text-indigo-500 focus:ring-indigo-500"
                    />
                    <span className="text-xs font-medium text-slate-300">
                      Password-protected private room
                    </span>
                  </label>

                  {isPrivate && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        {room?.isPrivate ? 'New Password (leave blank to keep current)' : 'Room Password'}
                      </label>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <p className="mt-1 text-[11px] text-amber-300/80">
                        Setting a new password removes every member except you. They must enter the new password to rejoin.
                      </p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
                  >
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </form>
              )}

              {/* Leave & Delete Actions */}
              <div className="pt-3 border-t border-slate-800 space-y-2.5">
                {/* The creator cannot leave (the server refuses); they can delete the room instead. */}
                {!isCreator && (
                  <button
                    type="button"
                    onClick={() => {
                      if (onLeaveRoom) onLeaveRoom();
                      onClose();
                    }}
                    className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors"
                  >
                    Leave Room
                  </button>
                )}

                {isCreator && (
                  !confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="w-full py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold border border-red-500/30 transition-colors"
                    >
                      Delete Room
                    </button>
                  ) : (
                    <div className="p-3 rounded-xl bg-red-950/40 border border-red-500/40 space-y-2">
                      <p className="text-xs text-red-300 font-medium">
                        Delete #{room?.name} and all its messages permanently?
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="flex-1 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleDelete}
                          disabled={saving}
                          className="flex-1 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                        >
                          {saving ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
