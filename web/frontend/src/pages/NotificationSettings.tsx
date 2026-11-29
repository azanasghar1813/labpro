// SMS / Email Settings (Phase 5 — the original had no such screen).
// Provider, sender and templates are saved per lab. Credentials are
// write-only: they are never shown back, and the API never returns them.
// Test-send never reports a fake success: with nothing configured it says
// so; with Twilio credentials it makes a real Twilio call and reports the
// result; with SMTP it reports whether the server is reachable and states
// plainly that no email is sent (no SMTP send client is bundled).
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { PageMessages } from './admin-common';

interface Settings {
  smsEnabled: boolean; smsProvider: string; smsSenderId: string | null; smsConfigured: boolean;
  smsWelcomeTemplate: string | null; smsReportReadyTemplate: string | null;
  emailEnabled: boolean; emailProvider: string; smtpHost: string | null; smtpPort: number | null;
  smtpUsername: string | null; emailFrom: string | null; emailConfigured: boolean;
  emailWelcomeTemplate: string | null; emailReportReadyTemplate: string | null;
}

export default function NotificationSettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Form state (credentials are entered fresh; never pre-filled).
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [smsProvider, setSmsProvider] = useState('None');
  const [smsSenderId, setSmsSenderId] = useState('');
  const [smsApiKey, setSmsApiKey] = useState('');
  const [smsApiSecret, setSmsApiSecret] = useState('');
  const [smsWelcome, setSmsWelcome] = useState('');
  const [smsReady, setSmsReady] = useState('');
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [emailProvider, setEmailProvider] = useState('None');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('');
  const [smtpUsername, setSmtpUsername] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [emailFrom, setEmailFrom] = useState('');
  const [emailWelcome, setEmailWelcome] = useState('');
  const [emailReady, setEmailReady] = useState('');

  const [testTo, setTestTo] = useState('');
  const [testMessage, setTestMessage] = useState('Test message from TayyahLab Pro.');
  const [testResult, setTestResult] = useState('');

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<Settings>('/notification-settings');
      setS(d);
      setSmsEnabled(d.smsEnabled); setSmsProvider(d.smsProvider); setSmsSenderId(d.smsSenderId || '');
      setSmsWelcome(d.smsWelcomeTemplate || ''); setSmsReady(d.smsReportReadyTemplate || '');
      setEmailEnabled(d.emailEnabled); setEmailProvider(d.emailProvider);
      setSmtpHost(d.smtpHost || ''); setSmtpPort(d.smtpPort ? String(d.smtpPort) : '');
      setSmtpUsername(d.smtpUsername || ''); setEmailFrom(d.emailFrom || '');
      setEmailWelcome(d.emailWelcomeTemplate || ''); setEmailReady(d.emailReportReadyTemplate || '');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load notification settings.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function save() {
    setBusy(true); setError(''); setToast('');
    try {
      const d = await api.put<{ message: string; settings: Settings }>('/notification-settings', {
        smsEnabled, smsProvider, smsSenderId: smsSenderId.trim() || undefined,
        smsApiKey: smsApiKey.trim() || undefined, smsApiSecret: smsApiSecret.trim() || undefined,
        smsWelcomeTemplate: smsWelcome.trim() || undefined, smsReportReadyTemplate: smsReady.trim() || undefined,
        emailEnabled, emailProvider, smtpHost: smtpHost.trim() || undefined,
        smtpPort: smtpPort ? Number(smtpPort) : undefined, smtpUsername: smtpUsername.trim() || undefined,
        smtpPassword: smtpPassword.trim() || undefined, emailFrom: emailFrom.trim() || undefined,
        emailWelcomeTemplate: emailWelcome.trim() || undefined, emailReportReadyTemplate: emailReady.trim() || undefined,
      });
      setToast(d.message);
      setSmsApiKey(''); setSmsApiSecret(''); setSmtpPassword('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save notification settings.');
    } finally { setBusy(false); }
  }

  async function testSend(channel: 'sms' | 'email') {
    setBusy(true); setError(''); setToast(''); setTestResult('');
    try {
      const d = await api.post<{ configured: boolean; sent: boolean; message: string }>('/notification-settings/test', {
        channel, to: testTo.trim(), message: testMessage.trim(),
      });
      setTestResult(d.message);
      if (!d.sent) setError(d.message);
      else setToast(d.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Test send failed.');
    } finally { setBusy(false); }
  }

  if (loading) return <div><h2>SMS / Email Settings</h2><p>Loading notification settings…</p></div>;
  if (!s) return <div><h2>SMS / Email Settings</h2><PageMessages toast={toast} error={error || 'Could not load notification settings.'} /></div>;

  return (
    <div>
      <h2>SMS / Email Settings</h2>
      <PageMessages toast={toast} error={error} />
      <p className="muted">
        SMS status: {s.smsConfigured ? 'credentials stored' : 'not configured'} · Email status: {s.emailConfigured ? 'SMTP host configured' : 'not configured'}.
        Credentials are stored only when you enter them and are never shown back.
      </p>

      <div className="card form-section">
        <h3>SMS</h3>
        <div className="form-grid">
          <label className="checkbox-row">
            <input type="checkbox" checked={smsEnabled} onChange={(e) => setSmsEnabled(e.target.checked)} /> SMS Enabled
          </label>
          <label>Provider
            <select value={smsProvider} onChange={(e) => setSmsProvider(e.target.value)}>
              <option value="None">None</option>
              <option value="Twilio">Twilio</option>
            </select>
          </label>
          <label>Sender ID / From Number
            <input value={smsSenderId} onChange={(e) => setSmsSenderId(e.target.value)} placeholder="e.g. +923000000000" />
          </label>
          <label>API Key (Account SID for Twilio)
            <input type="password" value={smsApiKey} onChange={(e) => setSmsApiKey(e.target.value)} placeholder={s.smsConfigured ? 'Stored — enter a new key to replace it' : 'Enter API key'} autoComplete="off" />
          </label>
          <label>API Secret (Auth Token for Twilio)
            <input type="password" value={smsApiSecret} onChange={(e) => setSmsApiSecret(e.target.value)} placeholder={s.smsConfigured ? 'Stored — enter a new secret to replace it' : 'Enter API secret'} autoComplete="off" />
          </label>
        </div>
        <label>Welcome SMS Template
          <textarea value={smsWelcome} onChange={(e) => setSmsWelcome(e.target.value)} rows={2} placeholder="Welcome message sent to new patients" />
        </label>
        <label>Report Ready SMS Template
          <textarea value={smsReady} onChange={(e) => setSmsReady(e.target.value)} rows={2} placeholder="Message sent when a report is ready" />
        </label>
      </div>

      <div className="card form-section">
        <h3>Email</h3>
        <div className="form-grid">
          <label className="checkbox-row">
            <input type="checkbox" checked={emailEnabled} onChange={(e) => setEmailEnabled(e.target.checked)} /> Email Enabled
          </label>
          <label>Provider
            <select value={emailProvider} onChange={(e) => setEmailProvider(e.target.value)}>
              <option value="None">None</option>
              <option value="SMTP">SMTP</option>
            </select>
          </label>
          <label>SMTP Host
            <input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="e.g. smtp.gmail.com" />
          </label>
          <label>SMTP Port
            <input type="number" min="1" max="65535" value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} placeholder="587" />
          </label>
          <label>SMTP Username
            <input value={smtpUsername} onChange={(e) => setSmtpUsername(e.target.value)} placeholder="SMTP username" />
          </label>
          <label>SMTP Password
            <input type="password" value={smtpPassword} onChange={(e) => setSmtpPassword(e.target.value)} placeholder={s.emailConfigured ? 'Stored — enter a new password to replace it' : 'Enter SMTP password'} autoComplete="off" />
          </label>
          <label>From Email
            <input value={emailFrom} onChange={(e) => setEmailFrom(e.target.value)} placeholder="e.g. lab@example.com" />
          </label>
        </div>
        <label>Welcome Email Template
          <textarea value={emailWelcome} onChange={(e) => setEmailWelcome(e.target.value)} rows={2} placeholder="Welcome email sent to new patients" />
        </label>
        <label>Report Ready Email Template
          <textarea value={emailReady} onChange={(e) => setEmailReady(e.target.value)} rows={2} placeholder="Email sent when a report is ready" />
        </label>
      </div>

      <div className="form-actions">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save Settings</button>
      </div>

      <div className="card form-section">
        <h3>Test Send</h3>
        <p className="muted">
          The test honestly reports what happened: “not configured” when nothing is set up, the real
          provider result when credentials exist. Sending stays disabled until real provider credentials exist.
        </p>
        <label>Destination (phone for SMS, email for Email)
          <input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="0300-0000000 or name@example.com" />
        </label>
        <label>Message
          <input value={testMessage} onChange={(e) => setTestMessage(e.target.value)} />
        </label>
        <div className="form-actions">
          <button type="button" className="btn-outline" disabled={busy} onClick={() => void testSend('sms')}>Send Test SMS</button>
          <button type="button" className="btn-outline" disabled={busy} onClick={() => void testSend('email')}>Send Test Email</button>
        </div>
        {testResult && <p className="muted">{testResult}</p>}
      </div>
    </div>
  );
}
