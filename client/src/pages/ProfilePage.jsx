import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import Avatar from '../components/Avatar';
import api from '../api/axios';

export default function ProfilePage() {
  const { user, updateUser, logoutEverywhere } = useAuth();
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
      setMessage({ type: 'error', text: 'Please select an image file' });
      return;
    }

    // Validate: max 5MB
    if (file.size > 5 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'Image must be smaller than 5MB' });
      return;
    }

    setUploading(true);
    setMessage({ type: '', text: '' });

    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const { data } = await api.post('/auth/avatar', formData);
      setAvatarPreview(data.avatarUrl);
      setMessage({ type: 'success', text: 'Avatar uploaded! Click Save to apply.' });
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
      setMessage({ type: 'success', text: 'Profile updated successfully!' });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Failed to save profile' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-screen flex flex-col bg-slate-950 overflow-hidden select-none">
      <Navbar />

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl">
            {/* Header */}
            <div className="flex items-center justify-between mb-8">
              <h1 className="text-2xl font-bold text-white">Edit Profile</h1>
              <button
                onClick={() => navigate(-1)}
                className="text-slate-400 hover:text-white text-sm flex items-center gap-1 hover:bg-slate-800 px-3 py-1.5 rounded-lg transition-colors"
              >
                ← Back
              </button>
            </div>

            {/* Status Message */}
            {message.text && (
              <div
                className={`mb-6 px-4 py-2.5 rounded-xl text-xs font-medium ${
                  message.type === 'error'
                    ? 'bg-red-500/10 border border-red-500/30 text-red-400'
                    : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                }`}
              >
                {message.text}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-6">
              {/* Avatar Section */}
              <div className="flex flex-col items-center gap-4">
                <div className="relative group">
                  <Avatar
                    user={{ username, avatar: avatarPreview }}
                    size="lg"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-medium cursor-pointer"
                  >
                    {uploading ? (
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      '📷 Change'
                    )}
                  </button>
                </div>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleAvatarSelect}
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="hidden"
                />
                <p className="text-slate-500 text-xs">Click avatar to change • PNG, JPG, GIF or WebP, max 2MB</p>
              </div>

              {/* Username */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Username</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  minLength={3}
                  maxLength={32}
                  pattern="[a-zA-Z0-9_.\-]{3,32}"
                  title="3-32 characters: letters, numbers, dot, dash or underscore"
                  required
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>

              {/* Email (read-only) */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Email</label>
                <input
                  type="email"
                  value={user?.email || ''}
                  disabled
                  className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-700/50 rounded-xl text-slate-500 text-sm cursor-not-allowed"
                />
                <p className="text-slate-600 text-[10px] mt-1">Email cannot be changed</p>
              </div>

              {/* Save Button */}
              <button
                type="submit"
                disabled={saving || uploading}
                className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed text-sm shadow-lg shadow-indigo-600/30"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </form>

            {/* Sessions */}
            <div className="mt-6 pt-5 border-t border-slate-700/50">
              <p className="text-xs text-slate-400 mb-2">
                Lost a device or signed in somewhere you shouldn&apos;t have? This signs out every browser and device.
              </p>
              <button
                type="button"
                onClick={async () => {
                  await logoutEverywhere();
                  navigate('/login');
                }}
                className="w-full py-2.5 border border-red-500/40 text-red-300 hover:bg-red-500/10 rounded-xl text-sm font-medium transition-colors"
              >
                Sign out of all devices
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
