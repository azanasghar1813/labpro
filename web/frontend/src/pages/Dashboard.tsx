import { useEffect, useState } from 'react';
import { api, getActiveApiBase, LOCAL_AGENT_API } from '../api';
import WhatsAppInstallModal from '../components/WhatsAppInstallModal';

interface Summary {
  totalPatientsServed: number;
  todayPatients: number;
  todaySamples: number;
  completedSamples: number;
  pendingSamples: number;
}

type AgentState = 'checking' | 'connected' | 'not-installed';

// Probe a local agent URL with a SHORT timeout. A refused connection (no
// agent installed) resolves to 'not-installed' — the card must never sit on
// "Checking…" forever (the original's defect, PDF §3.1). The agent's own
// status body is kept so the card can tell "installed but not configured"
// (WhatsApp without Meta credentials) apart from "not installed".
async function probeAgent(url: string, timeoutMs = 2000): Promise<{ state: AgentState; detail?: string; configured?: boolean; reason?: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { state: 'not-installed' };
    let body: { version?: string; status?: string; connected?: boolean; configured?: boolean; reason?: string | null } = {};
    try { body = await res.json(); } catch { /* plain-text status */ }
    return {
      state: 'connected',
      detail: body.version ? `version ${body.version}` : (body.status || ''),
      configured: body.configured,
      reason: body.reason ?? null,
    };
  } catch {
    return { state: 'not-installed' };
  } finally {
    clearTimeout(timer);
  }
}

export const PRINTING_AGENT_URL =
  'https://installer.pathcaresoft.com/pathcare_installers/printer_agent/Printing Agent.exe';

interface LabInfo { name: string; slogan?: string | null; logoUrl?: string | null; phone?: string | null; email?: string | null; address?: string | null }
interface StockWarning { id: number; name: string; balance: number; expireDate: string | null; warnings: string[] }
interface DownloadItem { name: string; version: string; url: string | null; qrDataUrl?: string | null }
interface DownloadsManifest {
  offlineAgent: DownloadItem;
  whatsappAgent: DownloadItem;
  mobileApp: DownloadItem;
}

export default function Dashboard() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [lab, setLab] = useState<LabInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [whatsapp, setWhatsapp] = useState<AgentState>('checking');
  const [whatsappDetail, setWhatsappDetail] = useState('');
  const [whatsappConfigured, setWhatsappConfigured] = useState(true);
  const [whatsappReason, setWhatsappReason] = useState<string | null>(null);
  const [printer, setPrinter] = useState<AgentState>('checking');
  const [offlineAgent, setOfflineAgent] = useState<AgentState>('checking');
  const [pendingSync, setPendingSync] = useState<number | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [showInstall, setShowInstall] = useState(false);
  const [checkingTarget, setCheckingTarget] = useState<'offlineAgent' | 'whatsappAgent' | 'mobileApp' | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<{ target: string; text: string } | null>(null);
  const [mobileModal, setMobileModal] = useState<DownloadItem | null>(null);
  // Phase 5: low-stock / expiry warnings from Inventory.
  const [stockWarnings, setStockWarnings] = useState<StockWarning[]>([]);

  useEffect(() => {
    api
      .get<LabInfo>('/lab-settings')
      .then(setLab)
      .catch(() => setLab(null));
    api
      .get<Summary>('/dashboard/summary')
      .then(setSummary)
      .catch(() => setLoadError('Could not load dashboard figures. Check that the API is running.'));
    api
      .get<{ warnings: StockWarning[] }>('/inventory/warnings')
      .then((d) => setStockWarnings(d.warnings))
      .catch(() => setStockWarnings([]));
    probeAgent('http://127.0.0.1:3001/status').then((r) => {
      setWhatsapp(r.state);
      setWhatsappDetail(r.detail || '');
      setWhatsappConfigured(r.configured !== false);
      setWhatsappReason(r.reason || null);
    });
    probeAgent('http://localhost:59160/status').then((r) => setPrinter(r.state));
    probeAgent(`${LOCAL_AGENT_API}/health`).then((r) => {
      setOfflineAgent(r.state);
      if (r.state === 'connected') {
        fetch(`${LOCAL_AGENT_API}/agent/sync-status`)
          .then((res) => (res.ok ? res.json() : null))
          .then((d) => { if (d && typeof d.pendingOutbox === 'number') setPendingSync(d.pendingOutbox); })
          .catch(() => {});
      }
    });
  }, []);

  async function triggerAgentSync() {
    setSyncingNow(true);
    setSyncMsg('');
    try {
      const res = await fetch(`${LOCAL_AGENT_API}/agent/sync-now`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Sync failed');
      setPendingSync(0);
      setSyncMsg('Synced with cloud.');
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncingNow(false);
    }
  }

  async function handleDownload(target: 'offlineAgent' | 'whatsappAgent' | 'mobileApp') {
    setCheckingTarget(target);
    setDownloadNotice(null);
    try {
      const manifest = await api.get<DownloadsManifest>('/agent-updates/downloads');
      const item = manifest[target];
      if (target === 'mobileApp') {
        setMobileModal(item);
        return;
      }
      if (!item?.url) {
        setDownloadNotice({
          target,
          text: `${item?.name || 'Installer'} (v${item?.version || '1.0.0'}) download URL is not configured on the server yet.`,
        });
        return;
      }
      setDownloadNotice({ target, text: `Downloading v${item.version}…` });
      const a = document.createElement('a');
      a.href = item.url;
      a.target = '_blank';
      a.rel = 'noreferrer';
      a.download = '';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      setDownloadNotice({
        target,
        text: err instanceof Error ? err.message : 'Could not check latest version.',
      });
    } finally {
      setCheckingTarget(null);
    }
  }

  return (
    <div className="dashboard-page">
      <div className="lab-hero-header">
        {lab?.logoUrl && (
          <img
            src={lab.logoUrl.startsWith('http') ? lab.logoUrl : `${getActiveApiBase()}${lab.logoUrl}`}
            alt="Lab logo"
            className="lab-hero-logo"
          />
        )}
        <div className="lab-hero-text">
          <h2>{lab?.name ?? 'Tayyaba Medical Store and Laboratory'}</h2>
          <p className="lab-hero-slogan">{lab?.slogan ?? 'We Provide Quality and Economy Together'}</p>
          {(lab?.phone || lab?.email || lab?.address) && (
            <p className="lab-hero-meta">
              {[lab?.address, lab?.phone ? `Phone: ${lab.phone}` : '', lab?.email].filter(Boolean).join('  ·  ')}
            </p>
          )}
        </div>
      </div>

      {loadError && <p className="error-box error">{loadError}</p>}

      {stockWarnings.length > 0 && (
        <section aria-label="Stock warnings" className="dash-panel dash-warning-panel">
          <h3 className="dash-panel-title">Stock Warnings ({stockWarnings.length})</h3>
          <ul className="dash-warning-list">
            {stockWarnings.map((w) => (
              <li key={w.id}><strong>{w.name}</strong> — {w.warnings.join('; ')}</li>
            ))}
          </ul>
          <p className="muted small">See Inventory for details and to adjust stock.</p>
        </section>
      )}

      <section aria-label="Agents" className="dash-panel">
        <h3 className="dash-panel-title">Agents &amp; Downloads</h3>
        <div className="agent-row-grid">
          <div className="agent-mini-card">
            <div className="agent-mini-top">
              <div className="agent-mini-name">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
                <span>WhatsApp Agent</span>
              </div>
              {whatsapp === 'checking' && <span className="status-pill pill-muted">Checking…</span>}
              {whatsapp === 'connected' && !whatsappConfigured && <span className="status-pill pill-warn">Not Configured</span>}
              {whatsapp === 'connected' && whatsappConfigured && <span className="status-pill pill-ok">Connected</span>}
              {whatsapp === 'not-installed' && (
                <button
                  className="agent-action-pill pill-warn-btn"
                  type="button"
                  disabled={checkingTarget === 'whatsappAgent'}
                  onClick={() => void handleDownload('whatsappAgent')}
                >
                  {checkingTarget === 'whatsappAgent' ? 'Checking…' : 'Install agent'}
                </button>
              )}
            </div>
            {whatsapp === 'connected' && !whatsappConfigured && (
              <p className="warning small">{whatsappReason || 'Add Meta credentials in the WhatsApp agent.'}</p>
            )}
            {whatsapp === 'connected' && whatsappConfigured && (
              <p className="ok small">Ready{whatsappDetail ? ` (${whatsappDetail})` : ''}</p>
            )}
            {whatsapp === 'not-installed' && (
              <div className="agent-mini-foot">
                <button className="agent-link-btn" type="button" onClick={() => setShowInstall(true)}>Setup guide</button>
                {downloadNotice?.target === 'whatsappAgent' && <span className="muted small">{downloadNotice.text}</span>}
              </div>
            )}
          </div>

          <div className="agent-mini-card">
            <div className="agent-mini-top">
              <div className="agent-mini-name">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" /></svg>
                <span>Printer Agent</span>
              </div>
              {printer === 'checking' && <span className="status-pill pill-muted">Checking…</span>}
              {printer === 'connected' && <span className="status-pill pill-ok">Connected</span>}
              {printer === 'not-installed' && (
                <button
                  className="agent-action-pill pill-warn-btn"
                  type="button"
                  disabled={checkingTarget === 'offlineAgent'}
                  onClick={() => void handleDownload('offlineAgent')}
                >
                  {checkingTarget === 'offlineAgent' ? 'Checking…' : 'Install agent'}
                </button>
              )}
            </div>
            {printer === 'connected' && <p className="ok small">Ready to print slips &amp; barcodes.</p>}
            {printer === 'not-installed' && downloadNotice?.target === 'offlineAgent' && (
              <p className="muted small">{downloadNotice.text}</p>
            )}
          </div>

          <div className="agent-mini-card">
            <div className="agent-mini-top">
              <div className="agent-mini-name">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1677ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>
                <span>Offline Agent</span>
              </div>
              {offlineAgent === 'checking' && <span className="status-pill pill-muted">Checking…</span>}
              {offlineAgent === 'connected' && <span className="status-pill pill-ok">Connected</span>}
              {offlineAgent === 'not-installed' && (
                <button
                  className="agent-action-pill pill-warn-btn"
                  type="button"
                  disabled={checkingTarget === 'offlineAgent'}
                  onClick={() => void handleDownload('offlineAgent')}
                >
                  {checkingTarget === 'offlineAgent' ? 'Checking…' : 'Install agent'}
                </button>
              )}
            </div>
            {offlineAgent === 'connected' && (
              <div className="agent-mini-foot">
                <span className="ok small">Pending sync: {pendingSync ?? 0}</span>
                <button className="agent-link-btn" type="button" disabled={syncingNow} onClick={() => void triggerAgentSync()}>
                  {syncingNow ? 'Syncing…' : 'Sync Now'}
                </button>
                {syncMsg && <span className="muted small">{syncMsg}</span>}
              </div>
            )}
          </div>

          <div className="agent-mini-card">
            <div className="agent-mini-top">
              <div className="agent-mini-name">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" /><line x1="12" y1="18" x2="12.01" y2="18" /></svg>
                <span>Mobile App</span>
              </div>
              <button
                className="agent-action-pill pill-info-btn"
                type="button"
                disabled={checkingTarget === 'mobileApp'}
                onClick={() => void handleDownload('mobileApp')}
              >
                {checkingTarget === 'mobileApp' ? 'Checking…' : 'Scan QR / APK'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="dash-split-grid">
        <section aria-label="Patients" className="dash-panel">
          <h3 className="dash-panel-title">Patients</h3>
          <div className="dash-kpi-row dash-kpi-2">
            <div className="dash-kpi dash-kpi-center kpi-blue">
              <span className="dash-kpi-icon kpi-icon-blue" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
              </span>
              <span className="dash-kpi-label">Total Patients Served</span>
              <strong className="dash-kpi-num">{summary?.totalPatientsServed ?? 0}</strong>
            </div>
            <div className="dash-kpi dash-kpi-center kpi-green">
              <span className="dash-kpi-icon kpi-icon-green" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="20" y1="8" x2="20" y2="14" /><line x1="23" y1="11" x2="17" y2="11" /></svg>
              </span>
              <span className="dash-kpi-label">Today Patients</span>
              <strong className="dash-kpi-num">{summary?.todayPatients ?? 0}</strong>
            </div>
          </div>
        </section>

        <section aria-label="Samples" className="dash-panel">
          <h3 className="dash-panel-title">Samples</h3>
          <div className="dash-kpi-row dash-kpi-3">
            <div className="dash-kpi dash-kpi-center kpi-blue">
              <span className="dash-kpi-icon kpi-icon-blue" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3h6" /><path d="M10 3v6l-4.5 7.5A2 2 0 0 0 7.2 19.5h9.6a2 2 0 0 0 1.7-3L14 9V3" /></svg>
              </span>
              <span className="dash-kpi-label">Today Samples</span>
              <strong className="dash-kpi-num">{summary?.todaySamples ?? 0}</strong>
            </div>
            <div className="dash-kpi dash-kpi-center kpi-green">
              <span className="dash-kpi-icon kpi-icon-green" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg>
              </span>
              <span className="dash-kpi-label">Completed</span>
              <strong className="dash-kpi-num">{summary?.completedSamples ?? 0}</strong>
            </div>
            <div className="dash-kpi dash-kpi-center kpi-amber">
              <span className="dash-kpi-icon kpi-icon-amber" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
              </span>
              <span className="dash-kpi-label">Pending</span>
              <strong className="dash-kpi-num">{summary?.pendingSamples ?? 0}</strong>
            </div>
          </div>
        </section>
      </div>

      {showInstall && <WhatsAppInstallModal onClose={() => setShowInstall(false)} />}
      {mobileModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="mobile-dl-title" onClick={() => setMobileModal(null)}>
          <div className="modal mobile-qr-modal" onClick={(e) => e.stopPropagation()}>
            <div className="login-help-modal-head">
              <h2 id="mobile-dl-title">LabPro Mobile App (v{mobileModal.version})</h2>
              <button type="button" className="login-help-close" onClick={() => setMobileModal(null)} aria-label="Close">×</button>
            </div>
            {mobileModal.url ? (
              <div className="mobile-qr-body">
                <p className="muted small">Scan this QR code with your Android phone camera to download the APK directly:</p>
                {mobileModal.qrDataUrl && (
                  <img src={mobileModal.qrDataUrl} alt="Mobile APK QR Code" className="mobile-qr-img" />
                )}
                <a className="btn-primary" href={mobileModal.url} target="_blank" rel="noreferrer" download>
                  Direct Download APK (v{mobileModal.version})
                </a>
              </div>
            ) : (
              <p className="muted">
                Mobile APK download URL is not configured on the server yet (set <code>MOBILE_APK_URL</code> in backend environment variables).
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
