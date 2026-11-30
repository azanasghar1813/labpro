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
  const [showPassword, setShowPassword] = useState(false);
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
        <div className="login-header">
          <div className="login-logo" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 3h6" />
              <path d="M10 3v6l-4.5 7.5A2 2 0 0 0 7.2 19.5h9.6a2 2 0 0 0 1.7-3L14 9V3" />
              <path d="M7.5 14.5h9" />
            </svg>
          </div>
          <div>
            <span className="login-brand-tag">TayyahLab Pro</span>
            <h1>Sign in</h1>
            <p className="login-subtitle">Tayyah Medical Store · LIMS Portal</p>
          </div>
        </div>

        <div className="login-tabs" role="tablist">
          {LOGIN_TYPES.map((t) => (
            <button
              key={t}
              type="button"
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

        <form onSubmit={onSubmit} className="login-form">
          <label>
            {isPatient ? 'Patient Number' : 'User ID'}
            <input
              value={userid}
              onChange={(e) => setUserid(e.target.value)}
              placeholder={isPatient ? 'Enter patient number' : 'Enter user ID'}
              autoComplete="username"
              required
            />
          </label>
          <label>
            {isPatient ? 'Patient Password' : 'Password'}
            <div className="login-password-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isPatient ? 'Enter patient password' : 'Enter password'}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className={showPassword ? 'login-pw-toggle is-visible' : 'login-pw-toggle'}
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path className="eye-outline" d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                  <circle className="eye-pupil" cx="12" cy="12" r="3" />
                  <line className="eye-slash" x1="3" y1="3" x2="21" y2="21" />
                </svg>
              </button>
            </div>
          </label>
          {error && (
            <div className="login-error" role="alert">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{error}</span>
            </div>
          )}
          <button className="btn-primary btn-block login-submit" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : `Sign in as ${type}`}
          </button>
        </form>

        <p className="login-footnote">
          Reference, Panel and Support logins have no accounts in this system — signing in with
          one of those types will show a real error, never a fake success.
        </p>
      </div>
    </div>
  );
}
