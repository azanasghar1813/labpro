// Change Password (§3.27): Current / New / Confirm, Update Password
// disabled until all fields are filled; on success the user is signed
// out (all tabs) and must sign in with the new password.
import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { useAuth } from '../auth';
import { PageMessages } from './admin-common';

export default function ChangePassword() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const timerRef = useRef<number | null>(null);
  const { logout } = useAuth();

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const filled = currentPassword !== '' && newPassword !== '' && confirmPassword !== '';

  async function change(e: React.FormEvent) {
    e.preventDefault();
    if (!filled) return;
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirm password do not match.');
      return;
    }
    setBusy(true); setError(''); setToast('');
    try {
      const d = await api.post<{ message: string; signOut: boolean }>('/change-password', {
        currentPassword, newPassword, confirmPassword,
      });
      setToast(d.message);
      // Sign out everywhere: logout() clears token + navigates to /login.
      timerRef.current = window.setTimeout(() => {
        logout();
      }, 1200);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the password.');
      setBusy(false);
    }
  }

  return (
    <div>
      <h2>Change Password</h2>
      <PageMessages toast={toast} error={error} />
      <form onSubmit={(e) => void change(e)} className="card form-section narrow-form">
        <label>Current Password
          <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
        </label>
        <label>New Password
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
        </label>
        <label>Confirm New Password
          <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
        </label>
        <p className="muted small">You will be signed out after a successful change. Sign in again with your new password.</p>
        <div className="form-actions">
          <button type="submit" className="btn-primary" disabled={!filled || busy}>Update Password</button>
        </div>
      </form>
    </div>
  );
}
