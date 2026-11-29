// Shared Phase 2 agent behaviour for the slip / report preview modals.
// The desktop agents are probed server-side (GET /agents/status): the
// WhatsApp agent at 127.0.0.1:3001 and the Printing Agent at
// localhost:59160, each with a short timeout. When an agent does not
// answer, the UI says so plainly and the send/print buttons stay disabled
// or report the real failure — never a silent failure, never a fake
// success.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import type { AgentStatus } from '../clinical';

export function useAgentStatus() {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    api
      .get<AgentStatus>('/agents/status')
      .then((s) => { if (!cancelled) { setStatus(s); setLoading(false); } })
      .catch(() => { if (!cancelled) { setStatus(null); setLoading(false); } });
    return () => { cancelled = true; };
  }, []);
  return { status, loading };
}

// Print button: POST /cases/:id/print. The caller displays the returned
// message (success or the real failure, e.g. "Printing Agent is not
// installed").
export async function printCase(caseId: string, kind: 'slip' | 'report'): Promise<string> {
  const d = await api.post<{ message: string }>(`/cases/${encodeURIComponent(caseId)}/print`, { kind });
  return d.message;
}

// WhatsApp section of a preview modal (matches the original's behaviour
// without the agent): the exact message, the WhatsApp Number field, and
// Send PDF / Send Link buttons that are disabled (greyed out) until the
// agent answers. When the agent is installed the buttons call the agent's
// /send through the backend and report the real result.
export function WhatsAppBox({ caseId, kind, phone, onResult }: {
  caseId: string; kind: 'slip' | 'report'; phone: string; onResult: (message: string, isError: boolean) => void;
}) {
  const { status, loading } = useAgentStatus();
  const [sending, setSending] = useState(false);
  const installed = status?.whatsapp.installed === true;
  // The agent answers but sending is disabled until Meta credentials are
  // configured in the agent (Phase 4 blocker) — the buttons stay disabled
  // and the UI says so plainly instead of failing on click.
  const configured = status?.whatsapp.configured !== false;
  const notConfiguredReason = status?.whatsapp.reason || 'WhatsApp Business credentials not configured';

  async function send(action: 'pdf' | 'link') {
    setSending(true);
    try {
      const d = await api.post<{ message: string }>(`/cases/${encodeURIComponent(caseId)}/whatsapp`, { kind, action });
      onResult(d.message, false);
    } catch (err) {
      onResult(err instanceof ApiError ? err.message : 'Could not send via WhatsApp.', true);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="wa-box">
      <h4>WhatsApp</h4>
      {loading ? (
        <p className="muted">Checking WhatsApp agent…</p>
      ) : !installed ? (
        <p className="warning">Agent not installed, Please install agent to send via WhatsApp</p>
      ) : !configured ? (
        <p className="warning">{notConfiguredReason} — add Meta credentials in the WhatsApp agent.</p>
      ) : (
        <p className="ok">WhatsApp agent is installed{status?.whatsapp.detail ? ` (${status.whatsapp.detail})` : ''}.</p>
      )}
      <label>
        WhatsApp Number
        <input type="text" value={phone} readOnly aria-label="WhatsApp Number" />
      </label>
      <div className="form-actions">
        <button type="button" className="btn-primary" disabled={!installed || !configured || sending} onClick={() => void send('pdf')}>
          {sending ? 'Sending…' : 'Send PDF'}
        </button>
        <button type="button" className="btn-outline" disabled={!installed || !configured || sending} onClick={() => void send('link')}>
          Send Link
        </button>
      </div>
    </div>
  );
}
