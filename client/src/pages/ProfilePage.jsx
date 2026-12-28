import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Avatar from '../components/Avatar';
import Icon from '../components/Icon';
import ThemeMenu from '../components/ThemeMenu';
import { Field, Spinner } from '../components/AuthLayout';
import { btn, card, alert } from '../ui/styles';
import api from '../api/axios';

export default function ProfilePage() {
  const { user, updateUser, logoutEverywhere, logout } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState(user?.username || '');
  const [avatarPreview, setAvatarPreview] = useState(user?.avatar || '');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const fileInputRef = useRef(null);

  const handleAvatarSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate: only images
    if (!file.type.startsWith('image/')) {
      setMessage({ type: 'error', text: 'Please choose a PNG, JPG, GIF or WebP image' });
      return;
    }

    // Same limit as the server (2 MB), so the user is told before uploading.
    if (file.size > 2 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'Image must be 2 MB or smaller' });
      return;
    }

    setUploading(true);
    setMessage({ type: '', text: '' });

    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const { data } = await api.post('/auth/avatar', formData);
      setAvatarPreview(data.avatarUrl);
      setMessage({ type: 'success', text: 'Avatar uploaded. Save changes to apply it.' });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Upload failed' });
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage({ type: '', text: '' });

    try {
      const { data } = await api.put('/auth/profile', {
        username: username.trim(),
        avatar: avatarPreview,
      });

      updateUser(data);
      setMessage({ type: 'success', text: 'Profile updated' });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Failed to save profile' });
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <header className="h-14 sticky top-0 z-40 grid grid-cols-3 items-center px-gutter-lg md:px-gutter-xl bg-surface-container/80 backdrop-blur-md border-b border-outline-variant/60">
        <button type="button" onClick={() => navigate('/lobby')} className="justify-self-start inline-flex items-center gap-1.5 text-label-md text-on-surface-variant hover:text-on-surface cursor-pointer">
          <Icon name="arrow-left" className="w-4 h-4" />
          Back to lobby
        </button>
        <h1 className="justify-self-center text-title-md text-on-surface whitespace-nowrap">Profile settings</h1>
        <div className="justify-self-end flex items-center gap-gutter-xs">
          <ThemeMenu compact />
          <button type="button" onClick={handleLogout} className="text-label-md text-on-surface-variant hover:text-on-surface px-gutter-sm py-1 rounded hover:bg-surface-container cursor-pointer">
            Logout
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-gutter-lg py-section">
        <section className={`w-full max-w-lg p-gutter-xl ${card} flex flex-col gap-gutter-lg animate-surface-enter`}>
          <div className="flex flex-col items-center gap-gutter-md text-center">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="relative group rounded-full cursor-pointer focus-visible:ring-2 focus-visible:ring-brand-indigo"
              aria-label="Change avatar"
            >
              <Avatar user={{ username, avatar: avatarPreview }} size="xl" />
              <span className="absolute inset-0 rounded-full bg-black/55 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-white text-label-md">
                {uploading ? (
                  <Spinner className="h-5 w-5" />
                ) : (
                  <>
                    <Icon name="camera" className="w-5 h-5" />
                    Change
                  </>
                )}
              </span>
            </button>
            <input type="file" ref={fileInputRef} onChange={handleAvatarSelect} accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" />
            <p className="text-body-sm text-on-surface-variant">Click avatar to change • PNG, JPG, GIF or WebP, max 2 MB</p>
          </div>

          {message.text && (
            <div role={message.type === 'error' ? 'alert' : 'status'} className={message.type === 'error' ? alert.error : alert.success}>
              <Icon name={message.type === 'error' ? 'alert-circle' : 'check-circle'} className={`w-[18px] h-[18px] ${message.type === 'error' ? 'text-danger' : 'text-online'}`} />
              <span>{message.text}</span>
            </div>
          )}

          <form onSubmit={handleSave} className="flex flex-col gap-gutter-lg">
            <Field
              id="profile-username"
              label="Username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              minLength={3}
              maxLength={32}
              pattern="[a-zA-Z0-9_.\-]{3,32}"
              title="3-32 characters: letters, numbers, dot, dash or underscore"
              required
              autoComplete="username"
              hint="3–32 characters: letters, numbers, dot, dash or underscore"
            />
            <Field id="profile-email" label="Email" type="email" value={user?.email || ''} disabled readOnly hint="Email cannot be changed" />
            <button type="submit" disabled={saving || uploading} className={`w-full ${btn.primary}`}>
              {saving && <Spinner />}
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </form>

          <div className="pt-gutter-lg border-t border-outline-variant/60 flex flex-col gap-gutter-sm">
            <h2 className="text-title-md text-on-surface">Sessions</h2>
            <p className="text-body-sm text-on-surface-variant">Lost a device or signed in somewhere you shouldn&apos;t have? This signs out every browser and device.</p>
            <div>
              <button
                type="button"
                onClick={async () => {
                  await logoutEverywhere();
                  navigate('/login');
                }}
                className={btn.dangerOutline}
              >
                Sign out of all devices
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
