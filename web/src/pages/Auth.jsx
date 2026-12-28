import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { API_URL, api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Brand } from '../components/AppLayout.jsx';
import { Button, Field, Notice } from '../components/ui.jsx';

const OAUTH_ERRORS = {
  google_not_configured: 'Google sign-in is not configured on this server.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_state: 'Sign-in session expired. Please try again.',
  google_token: 'Google sign-in failed. Please try again.',
  google_email_unverified: 'Your Google email address is not verified.',
};

const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/app');

function AuthShell({ title, sub, children }) {
  return (
    <div className="auth-wrap">
      <div className="auth-card stack-lg">
        <div style={{ display: 'flex', justifyContent: 'center' }}><Brand /></div>
        <div className="card stack-lg" style={{ padding: 28 }}>
          <div><h1 style={{ fontSize: 22 }}>{title}</h1>{sub && <p className="muted" style={{ marginTop: 6 }}>{sub}</p>}</div>
          {children}
        </div>
      </div>
    </div>
  );
}

function GoogleButton() {
  const { config } = useAuth();
  if (!config?.googleLogin) return null;
  return (
    <>
      <a className="btn oauth-btn btn-block" href={`${API_URL}/api/auth/google`}>
        <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>
        Continue with Google
      </a>
      <div className="or">or</div>
    </>
  );
}

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(OAUTH_ERRORS[params.get('error')] || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(form.email, form.password);
      nav(safeNext(params.get('next')));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Welcome back" sub="Sign in to continue creating clips.">
      {error && <Notice kind="danger">{error}</Notice>}
      <GoogleButton />
      <form className="stack" onSubmit={submit}>
        <Field label="Email"><input className="input" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <div style={{ textAlign: 'right' }}><Link to="/forgot-password" className="small muted">Forgot password?</Link></div>
        <Button variant="primary" block loading={busy} type="submit">Sign in</Button>
      </form>
      <p className="small muted" style={{ textAlign: 'center' }}>No account? <Link to={`/register${params.get('next') ? `?next=${encodeURIComponent(params.get('next'))}` : ''}`} className="grad-text" style={{ fontWeight: 600 }}>Create one free</Link></p>
    </AuthShell>
  );
}

export function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      await register(form);
      nav(safeNext(params.get('next')));
    } catch (err) {
      if (err.details) setFieldErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create your account" sub="Start turning long videos into shorts for free.">
      {error && <Notice kind="danger">{error}</Notice>}
      <GoogleButton />
      <form className="stack" onSubmit={submit}>
        <Field label="Name" error={fieldErrors.name}><input className="input" autoComplete="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Email" error={fieldErrors.email}><input className="input" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password" error={fieldErrors.password} hint="At least 8 characters, with a letter and a number.">
          <input className="input" type="password" autoComplete="new-password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Button variant="primary" block loading={busy} type="submit">Create account</Button>
      </form>
      <p className="small muted" style={{ textAlign: 'center' }}>Already have an account? <Link to="/login" className="grad-text" style={{ fontWeight: 600 }}>Sign in</Link></p>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/auth/forgot-password', { email });
      setMsg(r.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell title="Reset your password" sub="We'll email you a link to choose a new password.">
      {msg ? <Notice kind="success">{msg}</Notice> : (
        <form className="stack" onSubmit={submit}>
          {error && <Notice kind="danger">{error}</Notice>}
          <Field label="Email"><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Button variant="primary" block loading={busy} type="submit">Send reset link</Button>
        </form>
      )}
      <p className="small muted" style={{ textAlign: 'center' }}><Link to="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { refresh } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const token = params.get('token');

  const submit = async (e) => {
    e.preventDefault();
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/reset-password', { token, password });
      await refresh();
      nav('/app');
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  };
  if (!token) return <AuthShell title="Invalid link"><Notice kind="danger">This reset link is missing its token.</Notice></AuthShell>;
  return (
    <AuthShell title="Choose a new password">
      <form className="stack" onSubmit={submit}>
        {error && <Notice kind="danger">{error}</Notice>}
        <Field label="New password" hint="At least 8 characters, with a letter and a number."><input className="input" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Confirm password"><input className="input" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        <Button variant="primary" block loading={busy} type="submit">Update password</Button>
      </form>
    </AuthShell>
  );
}
