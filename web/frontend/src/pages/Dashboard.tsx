import { useEffect, useState } from 'react';
import { api, API_BASE } from '../api';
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
  }, []);

  return (
    <div>
      <div className="lab-banner">
        {lab?.logoUrl && <img src={lab.logoUrl.startsWith('http') ? lab.logoUrl : `${API_BASE}${lab.logoUrl}`} alt="Lab logo" style={{ maxHeight: 60 }} />}
        <h2>{lab?.name ?? 'Tayyaba Medical Store and Laboratory'}</h2>
        <p>{lab?.slogan ?? 'We Provide Quality and Economy Together'}</p>
        {(lab?.phone || lab?.email || lab?.address) && (
          <p className="muted small">{[lab?.address, lab?.phone ? `Phone: ${lab.phone}` : '', lab?.email].filter(Boolean).join(' | ')}</p>
        )}
      </div>

      {stockWarnings.length > 0 && (
        <section aria-label="Stock warnings">
          <h3>Stock Warnings ({stockWarnings.length})</h3>
          <div className="card">
            <ul>
              {stockWarnings.map((w) => (
                <li key={w.id}><strong>{w.name}</strong> — {w.warnings.join('; ')}</li>
              ))}
            </ul>
            <p className="muted small">See Inventory for details and to adjust stock.</p>
          </div>
        </section>
      )}

      <section aria-label="Agents">
        <h3>Agents</h3>
        <div className="cards">
          <div className="card">
            <h4>WhatsApp Agent</h4>
            {whatsapp === 'checking' && <p>Checking…</p>}
            {whatsapp === 'connected' && !whatsappConfigured && (
              <p className="warning">Connected — not configured: {whatsappReason || 'WhatsApp Business credentials not configured'}. Add Meta credentials in the WhatsApp agent.</p>
            )}
            {whatsapp === 'connected' && whatsappConfigured && <p className="ok">Connected{whatsappDetail ? ` (${whatsappDetail})` : ''}</p>}
            {whatsapp === 'not-installed' && (
              <>
                <p>Agent not installed.</p>
                <button className="btn-primary" onClick={() => setShowInstall(true)}>Install agent</button>
              </>
            )}
          </div>
          <div className="card">
            <h4>Printer Agent</h4>
            {printer === 'checking' && <p>Checking…</p>}
            {printer === 'connected' && <p className="ok">Connected — ready to print</p>}
            {printer === 'not-installed' && (
              <>
                <p>Agent not installed. Printing is unavailable until the agent is installed on this computer.</p>
                <a className="btn-primary" href={PRINTING_AGENT_URL} target="_blank" rel="noreferrer">
                  Install Printing Agent
                </a>
              </>
            )}
          </div>
          <div className="card">
            <h4>Offline Agent</h4>
            <p>Offline mode is available on the lab PC — see <code>offline-pc-app/offline/</code> (local database + app, syncs to the cloud when internet returns).</p>
            <p className="muted small">Runs locally with no internet; the sync engine pushes lab work up and pulls reference data down.</p>
          </div>
        </div>
      </section>

      <section aria-label="Patients and samples">
        <div className="cards">
          <div className="card">
            <h4>Patients</h4>
            {loadError && <p className="error">{loadError}</p>}
            <p>Total Patients Served: <strong>{summary?.totalPatientsServed ?? 0}</strong></p>
            <p>Today Patients: <strong>{summary?.todayPatients ?? 0}</strong></p>
          </div>
          <div className="card">
            <h4>Samples</h4>
            <p>Today Samples: <strong>{summary?.todaySamples ?? 0}</strong></p>
            <p>Completed: <strong>{summary?.completedSamples ?? 0}</strong></p>
            <p>Pending: <strong>{summary?.pendingSamples ?? 0}</strong></p>
          </div>
        </div>
      </section>

      <p className="muted small">
        WhatsApp installer: <a href={WHATSAPP_INSTALLER_URL} target="_blank" rel="noreferrer">WhatsApp Dispatcher Setup</a>
      </p>

      {showInstall && <WhatsAppInstallModal onClose={() => setShowInstall(false)} />}
    </div>
  );
}
