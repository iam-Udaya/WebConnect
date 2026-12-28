import { useState, useEffect, useMemo } from 'react';
import api from '../api/axios';
import Avatar from './Avatar';
import Icon from './Icon';
import Modal from './Modal';
import { Field, FormError, PasswordField, Spinner } from './AuthLayout';
import { btn, pill } from '../ui/styles';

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

  const tabBtn = (active) =>
    `py-gutter-sm text-label-md border-b-2 -mb-px transition-colors duration-state-change cursor-pointer ${
      active ? 'border-brand-indigo text-on-surface' : 'border-transparent text-on-surface-variant hover:text-on-surface'
    }`;

  return (
    <Modal title={room?.name} description="Room members & management" icon={room?.isPrivate ? 'lock' : 'hash'} onClose={onClose}>
      <div className="flex gap-gutter-lg border-b border-outline-variant/60 -mt-gutter-sm" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'members'} onClick={() => setTab('members')} className={tabBtn(tab === 'members')}>
          Members ({mergedMembers.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'settings'} onClick={() => setTab('settings')} className={tabBtn(tab === 'settings')}>
          {isCreator ? 'Room settings' : 'Room options'}
        </button>
      </div>

      <div className="max-h-[55vh] overflow-y-auto -mx-gutter-xs px-gutter-xs" role="tabpanel">
        {tab === 'members' ? (
          loadingMembers ? (
            <div className="py-gutter-xl flex justify-center" aria-busy="true">
              <span className="w-5 h-5 border-2 border-brand-indigo border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <ul className="flex flex-col gap-gutter-xs">
              {mergedMembers.map((m) => (
                <li key={m._id} className="flex items-center justify-between gap-gutter-md px-gutter-sm py-gutter-sm rounded hover:bg-surface-high/40">
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <Avatar user={m} size="md" online={m.isOnline} />
                    <div className="min-w-0">
                      <p className="text-label-lg text-on-surface truncate">
                        {m.username}
                        {m._id === currentUser?._id && <span className="text-on-surface-variant font-normal"> (you)</span>}
                      </p>
                      <p className={`text-label-md ${m.isOnline ? 'text-online' : 'text-on-surface-variant'}`}>{m.isOnline ? 'Online now' : 'Offline'}</p>
                    </div>
                  </div>
                  <span className={m.role === 'Creator' ? 'px-2 py-0.5 rounded-full text-label-sm bg-secondary-container text-on-secondary-container' : pill.neutral}>{m.role}</span>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="flex flex-col gap-gutter-lg">
            <FormError>{error}</FormError>

            {isCreator && (
              <form onSubmit={handleSave} className="flex flex-col gap-gutter-md">
                <Field id="manage-name" label="Room name" type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} required />
                <Field id="manage-description" label="Description" type="text" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={100} placeholder="What is this room about?" />
                <label className="flex items-center gap-gutter-sm cursor-pointer text-body-md text-on-surface">
                  <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} className="w-4 h-4 rounded-sm accent-[var(--color-brand-indigo)]" />
                  Password-protected private room
                </label>
                {isPrivate && (
                  <PasswordField
                    id="manage-password"
                    label={room?.isPrivate ? 'New password (leave blank to keep current)' : 'Room password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                  >
                    <p className="flex items-start gap-1.5 text-body-sm text-on-warning-container">
                      <Icon name="alert-triangle" className="w-3.5 h-3.5 mt-0.5 text-warning" />
                      Setting a new password removes every member except you. They must enter the new password to rejoin.
                    </p>
                  </PasswordField>
                )}
                <button type="submit" disabled={saving} className={`w-full ${btn.primary}`}>
                  {saving && <Spinner />}
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
              </form>
            )}

            <div className={`flex flex-col gap-gutter-sm ${isCreator ? 'pt-gutter-lg border-t border-outline-variant/60' : ''}`}>
              {/* The creator cannot leave (the server refuses); they can delete the room instead. */}
              {!isCreator && (
                <button
                  type="button"
                  onClick={() => {
                    if (onLeaveRoom) onLeaveRoom();
                    onClose();
                  }}
                  className={`w-full ${btn.secondary} py-2`}
                >
                  <Icon name="logout" className="w-4 h-4" />
                  Leave room
                </button>
              )}

              {isCreator &&
                (!confirmDelete ? (
                  <button type="button" onClick={() => setConfirmDelete(true)} className={`w-full ${btn.dangerOutline}`}>
                    <Icon name="trash" className="w-4 h-4" />
                    Delete room
                  </button>
                ) : (
                  <div className="p-gutter-md rounded-md bg-error-container/80 border border-danger/50 flex flex-col gap-gutter-sm" role="alert">
                    <p className="text-body-sm text-on-error-container">Delete #{room?.name} and all its messages permanently? This cannot be undone.</p>
                    <div className="flex gap-gutter-sm justify-end">
                      <button type="button" onClick={() => setConfirmDelete(false)} className={btn.ghost}>
                        Cancel
                      </button>
                      <button type="button" onClick={handleDelete} disabled={saving} className={`${btn.danger} py-1.5 text-label-md`}>
                        {saving ? 'Deleting…' : 'Delete permanently'}
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
