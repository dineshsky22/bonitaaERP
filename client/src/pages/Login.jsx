import { useState } from 'react';
import { useAuth } from '../auth.jsx';

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const signIn = async (e, p) => {
    setError('');
    setBusy(true);
    try { await login(e, p); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="login-page">
      <div className="login-art">
        <div className="login-logo">bonitaa</div>
        <div className="login-tag">Skin &amp; Hair Clinic</div>
        <h1>Clinic ERP</h1>
        <p>Leads, walk-ins, patients, billing, staff, machines and CCTV in one place, with Claude to answer questions about the business.</p>
      </div>
      <form className="login-card" onSubmit={(e) => { e.preventDefault(); signIn(email, password); }}>
        <h2>Sign in</h2>
        <p className="muted">Use your clinic staff account.</p>
        <label className="field">
          <span>Login ID</span>
          <input type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <div className="error-note">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
