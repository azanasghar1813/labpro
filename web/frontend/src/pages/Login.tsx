import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../auth';

const LOGIN_TYPES = ['Lab', 'Reference', 'Panel', 'Patient', 'Support'] as const;
type LoginType = (typeof LOGIN_TYPES)[number];

export default function Login() {
  const [type, setType] = useState<LoginType>('Lab');
  const [userid, setUserid] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  // The original demo URL carries ?t=l&id=<userid>&pw=<password> and
  // auto-fills the login form; honour the same parameters here.
  useEffect(() => {
    const id = params.get('id');
    const pw = params.get('pw');
    if (id) setUserid(id);
    if (pw) setPassword(pw);
  }, [params]);

  useEffect(() => {
    if (user) navigate(user.role === 'Patient' ? '/online-report' : '/home', { replace: true });
  }, [user, navigate]);

  const isPatient = type === 'Patient';

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(userid.trim(), password, type);
      navigate(type === 'Patient' ? '/online-report' : '/home', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <h1>Sign in</h1>
        <p className="muted">TayyahLab Pro</p>
        <div className="login-tabs" role="tablist">
          {LOGIN_TYPES.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={type === t}
              className={type === t ? 'tab active' : 'tab'}
              onClick={() => {
                setType(t);
                setError('');
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <form onSubmit={onSubmit}>
          <label>
            {isPatient ? 'Patient Number' : 'User ID'}
            <input
              value={userid}
              onChange={(e) => setUserid(e.target.value)}
              placeholder={isPatient ? 'Patient Number' : 'User ID'}
              autoComplete="username"
              required
            />
          </label>
          <label>
            {isPatient ? 'Patient Password' : 'Password'}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isPatient ? 'Patient Password' : 'Password'}
              autoComplete="current-password"
              required
            />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : `Sign in as ${type}`}
          </button>
        </form>
        <p className="muted small">
          Reference, Panel and Support logins have no accounts in this system — signing in with
          one of those types will show a real error, never a fake success.
        </p>
      </div>
    </div>
  );
}
