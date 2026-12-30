import { useState } from 'react';
import { LogIn } from 'lucide-react';
import { api } from '../../api.js';
import { setSession } from '../../session.js';
import { ErrorBox } from '../../components/ui.jsx';

export default function Login({ notice, onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) return setError(new Error('Enter your email and password.'));
    setBusy(true);
    try {
      const { token, staff } = await api('/auth/login', { method: 'POST', body: { email: email.trim(), password } });
      const session = { token, staff };
      setSession(session);
      onLogin(session);
    } catch (err) {
      setError(err);
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page narrow stack">
      {notice && <div className="banner banner-warn" role="status"><p>{notice}</p></div>}
      <form className="card stack" onSubmit={submit} noValidate>
        <div>
          <h1 style={{ marginBottom: 4 }}>Staff login</h1>
          <p className="muted" style={{ marginBottom: 0 }}>
            For department heads and field officers. Citizens don&rsquo;t need an account.
          </p>
        </div>
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <ErrorBox error={error} />}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          <LogIn size={18} aria-hidden="true" /> {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
