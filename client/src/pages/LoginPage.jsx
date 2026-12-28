import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import AuthLayout, { Field, FormError, PasswordField, Spinner } from '../components/AuthLayout';
import { btn } from '../ui/styles';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/auth/login', form);
      login(data, data.accessToken);
      navigate('/lobby');
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      subtitle="Sign in to your account"
      footer={
        <>
          Don&apos;t have an account?
          <Link to="/register" className="ml-1 text-label-md text-on-primary-container hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <FormError>{error}</FormError>
      <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-lg">
        <Field
          id="login-email"
          label="Email or username"
          type="text"
          name="email"
          value={form.email}
          onChange={handleChange}
          required
          autoComplete="username"
          placeholder="you@company.com or username"
        />
        <PasswordField
          id="login-password"
          label="Password"
          name="password"
          value={form.password}
          onChange={handleChange}
          required
          autoComplete="current-password"
          placeholder="Enter your password"
        />
        <button type="submit" disabled={loading} className={`w-full ${btn.primary}`}>
          {loading && <Spinner />}
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthLayout>
  );
}
