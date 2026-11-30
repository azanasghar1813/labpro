import { useEffect, useState } from 'react';
import { api, getActiveApiBase, LOCAL_AGENT_API } from '../api';
import WhatsAppInstallModal, { WHATSAPP_INSTALLER_URL } from '../components/WhatsAppInstallModal';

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

  return (
    <div className="dashboard-page">
      <div className="lab-banner">
        <div className="lab-banner-main">
          {lab?.logoUrl ? (
            <img src={lab.logoUrl.startsWith('http') ? lab.logoUrl : `${getActiveApiBase()}${lab.logoUrl}`} alt="Lab logo" className="lab-banner-logo" />
          ) : (
            <div className="lab-banner-emblem" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 3h6" />
                <path d="M10 3v6l-4.5 7.5A2 2 0 0 0 7.2 19.5h9.6a2 2 0 0 0 1.7-3L14 9V3" />
                <path d="M7.5 14.5h9" />
              </svg>
            </div>
          )}
          <div>
            <h2>{lab?.name ?? 'Tayyaba Medical Store and Laboratory'}</h2>
            <p className="lab-banner-slogan">{lab?.slogan ?? 'We Provide Quality and Economy Together'}</p>
            {(lab?.phone || lab?.email || lab?.address) && (
              <p className="lab-banner-meta">{[lab?.address, lab?.phone ? `Phone: ${lab.phone}` : '', lab?.email].filter(Boolean).join('  ·  ')}</p>
            )}
          </div>
        </div>
      </div>

      {loadError && <p className="error-box error">{loadError}</p>}

      <section aria-label="Patients and samples" className="dash-section">
        <h3 className="dash-section-title">Overview</h3>
        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-label">Total Patients Served</span>
            <strong className="stat-value">{summary?.totalPatientsServed ?? 0}</strong>
          </div>
          <div className="stat-card stat-blue">
            <span className="stat-label">Today Patients</span>
            <strong className="stat-value">{summary?.todayPatients ?? 0}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Today Samples</span>
            <strong className="stat-value">{summary?.todaySamples ?? 0}</strong>
          </div>
          <div className="stat-card stat-green">
            <span className="stat-label">Completed Samples</span>
            <strong className="stat-value">{summary?.completedSamples ?? 0}</strong>
          </div>
          <div className="stat-card stat-amber">
            <span className="stat-label">Pending Samples</span>
            <strong className="stat-value">{summary?.pendingSamples ?? 0}</strong>
          </div>
        </div>
      </section>

      {stockWarnings.length > 0 && (
        <section aria-label="Stock warnings" className="dash-section">
          <h3 className="dash-section-title">Stock Warnings ({stockWarnings.length})</h3>
          <div className="card dash-warning-card">
            <ul className="dash-warning-list">
              {stockWarnings.map((w) => (
                <li key={w.id}><strong>{w.name}</strong> — {w.warnings.join('; ')}</li>
              ))}
            </ul>
            <p className="muted small">See Inventory for details and to adjust stock.</p>
          </div>
        </section>
      )}

      <section aria-label="Agents" className="dash-section">
        <h3 className="dash-section-title">Desktop &amp; Offline Agents</h3>
        <div className="cards">
          <div className="card agent-card">
            <div className="agent-card-head">
              <h4>WhatsApp Agent</h4>
              {whatsapp === 'checking' && <span className="status-pill pill-muted">Checking…</span>}
              {whatsapp === 'connected' && !whatsappConfigured && <span className="status-pill pill-warn">Not Configured</span>}
              {whatsapp === 'connected' && whatsappConfigured && <span className="status-pill pill-ok">Connected</span>}
              {whatsapp === 'not-installed' && <span className="status-pill pill-muted">Not Installed</span>}
            </div>
            {whatsapp === 'checking' && <p className="muted small">Checking local WhatsApp agent…</p>}
            {whatsapp === 'connected' && !whatsappConfigured && (
              <p className="warning small">{whatsappReason || 'WhatsApp Business credentials not configured'}. Add Meta credentials in the WhatsApp agent.</p>
            )}
            {whatsapp === 'connected' && whatsappConfigured && (
              <p className="ok small">Ready to send{whatsappDetail ? ` (${whatsappDetail})` : ''}</p>
            )}
            {whatsapp === 'not-installed' && (
              <>
                <p className="muted small">Agent not installed on this computer.</p>
                <button className="btn-primary btn-sm" onClick={() => setShowInstall(true)}>Install agent</button>
              </>
            )}
          </div>

          <div className="card agent-card">
            <div className="agent-card-head">
              <h4>Printer Agent</h4>
              {printer === 'checking' && <span className="status-pill pill-muted">Checking…</span>}
              {printer === 'connected' && <span className="status-pill pill-ok">Connected</span>}
              {printer === 'not-installed' && <span className="status-pill pill-muted">Not Installed</span>}
            </div>
            {printer === 'checking' && <p className="muted small">Checking local printing agent…</p>}
            {printer === 'connected' && <p className="ok small">Connected — ready to print slips &amp; barcodes.</p>}
            {printer === 'not-installed' && (
              <>
                <p className="muted small">Printing is unavailable until the agent is installed on this computer.</p>
                <a className="btn-primary btn-sm" href={PRINTING_AGENT_URL} target="_blank" rel="noreferrer">
                  Install Printing Agent
                </a>
              </>
            )}
          </div>

          <div className="card agent-card">
            <div className="agent-card-head">
              <h4>Offline Agent</h4>
              {offlineAgent === 'checking' && <span className="status-pill pill-muted">Checking…</span>}
              {offlineAgent === 'connected' && <span className="status-pill pill-ok">Connected</span>}
              {offlineAgent === 'not-installed' && <span className="status-pill pill-muted">Not Installed</span>}
            </div>
            {offlineAgent === 'checking' && <p className="muted small">Checking local offline agent…</p>}
            {offlineAgent === 'connected' && (
              <>
                <p className="ok small">
                  Ready for offline failover{pendingSync !== null ? ` · Pending sync: ${pendingSync}` : ''}
                </p>
                <button className="btn-outline btn-sm" type="button" disabled={syncingNow} onClick={() => void triggerAgentSync()}>
                  {syncingNow ? 'Syncing…' : 'Sync Now'}
                </button>
                {syncMsg && <p className="muted small">{syncMsg}</p>}
              </>
            )}
            {offlineAgent === 'not-installed' && (
              <>
                <p className="muted small">Install <code>LabPro-Agent.exe</code> on the lab PC for offline work + auto two-way sync.</p>
                <p className="muted small">Auto-switches seamlessly when internet goes down.</p>
              </>
            )}
          </div>
        </div>
      </section>

      <p className="muted small dash-installer-note">
        WhatsApp installer: <a href={WHATSAPP_INSTALLER_URL} target="_blank" rel="noreferrer">WhatsApp Dispatcher Setup</a>
      </p>

      {showInstall && <WhatsAppInstallModal onClose={() => setShowInstall(false)} />}
    </div>
  );
}
