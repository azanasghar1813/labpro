import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../auth';

const LOGIN_TYPES = ['Lab', 'Reference', 'Panel', 'Patient'] as const;
type LoginType = (typeof LOGIN_TYPES)[number];

function LoginTypeIcon({ type }: { type: LoginType }) {
  if (type === 'Lab') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 3h6" />
        <path d="M10 3v6l-4.5 7.5A2 2 0 0 0 7.2 19.5h9.6a2 2 0 0 0 1.7-3L14 9V3" />
        <path d="M7.5 14.5h9" />
      </svg>
    );
  }
  if (type === 'Reference') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
        <path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6" />
      </svg>
    );
  }
  if (type === 'Panel') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="13" width="3.5" height="7" rx="1" />
        <rect x="10.25" y="9" width="3.5" height="11" rx="1" />
        <rect x="16.5" y="4" width="3.5" height="16" rx="1" />
      </svg>
    );
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9.5" cy="7.5" r="3.5" />
      <path d="M3 20c0-3.5 3-5.5 6.5-5.5S16 16.5 16 20" />
      <path d="M19.5 8.5c-.8-.9-2.2-.8-2.8.2-.6-1-2-1.1-2.8-.2-.8.9-.6 2.3.4 3.2l2.4 2.1 2.4-2.1c1-.9 1.2-2.3.4-3.2Z" />
    </svg>
  );
}

export default function Login() {
  const [type, setType] = useState<LoginType>('Lab');
  const [userid, setUserid] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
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
      <div className="login-wrapper">
        <div className="login-split-card">
          <aside className="login-hero">
            <img src="/login-lab.webp" alt="" className="login-hero-bg" aria-hidden="true" />
            <div className="login-hero-overlay" />
            <div className="login-hero-content">
              <div className="login-hero-top">
                <div className="login-hero-brand">
                  <div className="login-hero-logo" aria-hidden="true">
                    <svg width="34" height="34" viewBox="0 0 36 36" fill="none">
                      <defs>
                        <linearGradient id="labpro-grad" x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#7dd3fc" />
                          <stop offset="100%" stopColor="#38bdf8" />
                        </linearGradient>
                      </defs>
                      <path d="M5 24.5C7 29.5 14 32 22 29.5C27.5 27.8 31 23.5 31.5 19" stroke="url(#labpro-grad)" strokeWidth="2.4" strokeLinecap="round" opacity="0.9" />
                      <path d="M14 5h8M15.5 5v6.5l-5.8 9.8A2.8 2.8 0 0 0 12.1 25.5h11.8a2.8 2.8 0 0 0 2.4-4.2l-5.8-9.8V5" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M18 15.2c1.6 2 2.4 3.4 2.4 4.5a2.4 2.4 0 1 1-4.8 0c0-1.1.8-2.5 2.4-4.5Z" fill="#38bdf8" />
                    </svg>
                  </div>
                  <div>
                    <div className="login-hero-name">
                      Lab<span>Pro</span>
                    </div>
                    <div className="login-hero-sub">Laboratory Management System</div>
                  </div>
                </div>
                <p className="login-hero-lab">Tayyaba Medical Store &amp; Laboratory</p>
              </div>

              <div className="login-hero-copy">
                <h2>
                  Smart Lab.
                  <br />
                  <span>Better Care.</span>
                </h2>
              </div>

              <div className="login-hero-features">
                <div className="login-feature">
                  <span className="login-feature-icon" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3h6v4l4 8a2 2 0 0 1-1.8 3H6.8A2 2 0 0 1 5 15l4-8V3Z" /></svg>
                  </span>
                  <span>Manage Tests</span>
                </div>
                <div className="login-feature">
                  <span className="login-feature-icon" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6" /><path d="M8 13h8" /><path d="M8 17h5" /></svg>
                  </span>
                  <span>View Reports</span>
                </div>
                <div className="login-feature">
                  <span className="login-feature-icon" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                  </span>
                  <span>Patient Records</span>
                </div>
                <div className="login-feature">
                  <span className="login-feature-icon" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></svg>
                  </span>
                  <span>Secure Access</span>
                </div>
              </div>
            </div>
            <svg className="login-hero-curve" viewBox="0 0 60 600" preserveAspectRatio="none" aria-hidden="true">
              <path d="M42,0 C12,150 60,300 22,450 C6,520 18,570 36,600 L60,600 L60,0 Z" fill="#ffffff" />
            </svg>
          </aside>

          <main className="login-panel">
            <div className="login-panel-top">
              <button
                type="button"
                className="login-help-btn"
                onClick={() => setShowHelp(true)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 13v-2a8 8 0 0 1 16 0v2" />
                  <rect x="2" y="12" width="4" height="6" rx="1.5" />
                  <rect x="18" y="12" width="4" height="6" rx="1.5" />
                  <path d="M20 18a3 3 0 0 1-3 3h-3" />
                </svg>
                <span>Need Help?</span>
              </button>
            </div>

            <div className="login-panel-head">
              <h1>Welcome Back!</h1>
              <p className="login-subtitle">Sign in to your <strong>LabPro</strong> account</p>
              <div className="login-accent-bar" />
            </div>

            <div className="login-type-grid" role="tablist" aria-label="Login Type">
              {LOGIN_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={type === t}
                  className={type === t ? 'login-type-card active' : 'login-type-card'}
                  onClick={() => {
                    setType(t);
                    setError('');
                  }}
                >
                  <LoginTypeIcon type={t} />
                  <span>{t}</span>
                </button>
              ))}
            </div>

            <form onSubmit={onSubmit} className="login-form">
              <label>
                <span className="login-label-row">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6" />
                  </svg>
                  <span>{isPatient ? 'Patient Number' : 'User ID'}</span>
                </span>
                <input
                  value={userid}
                  onChange={(e) => setUserid(e.target.value)}
                  placeholder={isPatient ? 'Enter patient number' : 'Enter user ID'}
                  autoComplete="username"
                  required
                />
              </label>

              <label>
                <span className="login-label-row">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                  <span>{isPatient ? 'Patient Password' : 'Password'}</span>
                </span>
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

              <button className="login-btn" type="submit" disabled={busy}>
                {busy ? 'Signing in…' : `Sign in as ${type}`}
              </button>
            </form>
          </main>
        </div>

        <footer className="login-footer">
          © 2026 <strong>LabPro</strong> by <a href="https://azanasghar.me" target="_blank" rel="noreferrer">azanasghar.me</a> · Tayyaba Medical Store and Laboratory
        </footer>
      </div>

      {showHelp && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="help-modal-title" onClick={() => setShowHelp(false)}>
          <div className="modal login-help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="login-help-modal-head">
              <h2 id="help-modal-title">Need Help?</h2>
              <button type="button" className="login-help-close" onClick={() => setShowHelp(false)} aria-label="Close">×</button>
            </div>
            <div className="login-help-section">
              <h3>Tayyaba Medical Store and Laboratory</h3>
              <p className="muted small">For patient reports, test bookings, or reception assistance, please contact the laboratory desk.</p>
              <div className="login-help-row">
                <span>Lab Phone:</span>
                <a href="tel:03006761503">03006761503</a>
              </div>
            </div>
            <div className="login-help-divider" />
            <div className="login-help-section">
              <h3>Contact Developer</h3>
              <p className="muted small">Technical support, software setup, or custom LIMS inquiries:</p>
              <div className="login-help-row">
                <span>Portfolio:</span>
                <a href="https://azanasghar.me" target="_blank" rel="noreferrer">azanasghar.me</a>
              </div>
              <div className="login-help-row">
                <span>Phone:</span>
                <a href="tel:03427066034">03427066034</a>
              </div>
            </div>
            <div className="login-help-actions">
              <button type="button" className="btn-primary" onClick={() => setShowHelp(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
