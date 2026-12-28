import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import AuthLayout, { Field, FormError, PasswordField, Spinner } from '../components/AuthLayout';
import { btn } from '../ui/styles';

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;

function usernameProblem(name) {
  if (!name) return '';
  if (/\s/.test(name)) return 'Spaces are not allowed in usernames.';
  const bad = [...new Set(name.replace(/[a-zA-Z0-9_.-]/g, ''))];
  if (bad.length) return `${bad.map((c) => `"${c}"`).join(', ')} ${bad.length > 1 ? 'are' : 'is'} not allowed in usernames.`;
  if (name.length > 32) return 'Usernames can be at most 32 characters.';
  return '';
}

/** 0-4: length plus variety of character classes. */
function passwordStrength(pw) {
  if (!pw) return 0;
  let score = pw.length >= 8 ? 1 : 0;
  if (pw.length >= 12) score += 1;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes >= 2) score += 1;
  if (classes >= 3 && pw.length >= 10) score += 1;
  return Math.min(4, score);
}
const STRENGTH = [
  { label: 'Too short', color: 'bg-danger', text: 'text-danger' },
  { label: 'Weak', color: 'bg-danger', text: 'text-danger' },
  { label: 'Fair', color: 'bg-warning', text: 'text-warning' },
  { label: 'Good', color: 'bg-brand-indigo', text: 'text-brand-indigo' },
  { label: 'Strong', color: 'bg-online', text: 'text-online' },
];

export default function RegisterPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/auth/register', form);
      login(data, data.accessToken);
      navigate('/lobby');
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Server connection error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const nameError = usernameProblem(form.username);
  const strength = passwordStrength(form.password);
  const s = STRENGTH[strength];

  return (
    <AuthLayout
      subtitle="Create your account"
      footer={
        <>
          Already have an account?
          <Link to="/login" className="ml-1 text-label-md text-on-primary-container hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <FormError>{error}</FormError>
      <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
        <Field
          id="reg-username"
          label="Username"
          type="text"
          name="username"
          value={form.username}
          onChange={handleChange}
          required
          minLength={3}
          maxLength={32}
          pattern="[a-zA-Z0-9_.\-]{3,32}"
          title="3-32 characters: letters, numbers, dot, dash or underscore"
          autoComplete="username"
          placeholder="your_username"
          hint="3–32 characters: letters, numbers, dot, dash or underscore"
          error={nameError}
        />
        <Field
          id="reg-email"
          label="Email"
          type="email"
          name="email"
          value={form.email}
          onChange={handleChange}
          required
          autoComplete="email"
          placeholder="you@company.com"
        />
        <PasswordField
          id="reg-password"
          label="Password"
          name="password"
          value={form.password}
          onChange={handleChange}
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          placeholder="Create a strong password"
          hint="8–72 characters"
        >
          {form.password && (
            <div className="flex items-center gap-gutter-sm mt-1" aria-live="polite">
              <div className="flex-1 grid grid-cols-4 gap-1.5 h-1.5" aria-hidden="true">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className={`rounded-full ${i <= strength ? s.color : 'bg-surface-high'}`} />
                ))}
              </div>
              <span className={`text-label-sm ${s.text}`}>{s.label}</span>
            </div>
          )}
        </PasswordField>
        <div className="pt-gutter-xs">
          <button type="submit" disabled={loading || (form.username && !USERNAME_RE.test(form.username) && !!nameError)} className={`w-full ${btn.primary}`}>
            {loading && <Spinner />}
            {loading ? 'Creating account…' : 'Create account'}
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
