// Refund modal (Phase 5): refund a paid case, partial or full. Shows the
// case's Paid / Due Paid / Balance, the refundable amount (what the patient
// has currently paid) and the refund history. Over-refund is rejected
// server-side and shown as a real error; every refund is audit-logged.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { PAYMENT_MODES, money, type CaseRow } from '../clinical';

interface RefundRow { id: number; amount: number; paymentMode: string; reason: string | null; refundedBy: string | null; createdAt: string }
interface RefundInfo {
  case: { id: number; caseId: string; total: number; net: number; paid: number; duePaid: number; balance: number };
  totalRefunded: number; refundable: number; refunds: RefundRow[];
}

export default function RefundModal({ caseRow, onClose, onRefunded }: {
  caseRow: CaseRow; onClose: () => void; onRefunded: (message: string) => void;
}) {
  const [info, setInfo] = useState<RefundInfo | null>(null);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('Cash');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const d = await api.get<RefundInfo>(`/cases/${encodeURIComponent(caseRow.case_id)}/refunds`);
      setInfo(d);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load refund details.');
    }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refundAmount = Number(amount) || 0;
  const overRefund = info ? refundAmount > info.refundable : false;

  async function confirm() {
    setError('');
    if (!amount || refundAmount <= 0) { setError('Refund amount must be greater than 0.'); return; }
    if (!info) return;
    if (overRefund) { setError(`Refund (Rs ${refundAmount.toFixed(2)}) cannot be more than the refundable amount (Rs ${info.refundable.toFixed(2)}).`); return; }
    setSaving(true);
    try {
      const d = await api.post<{ message: string }>(`/cases/${encodeURIComponent(caseRow.case_id)}/refund`, {
        amount: refundAmount, paymentMode: mode, reason: reason.trim() || undefined,
      });
      onRefunded(d.message || 'Refund recorded successfully.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record the refund.');
    } finally { setSaving(false); }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Refund">
      <div className="modal modal-wide">
        <h2>Refund — Case {caseRow.case_id}</h2>
        <p className="muted">{caseRow.full_name} (MRN {caseRow.mrn})</p>
        {info ? (
          <>
            <dl className="saved-grid">
              <dt>Total</dt><dd>{money(info.case.total)}</dd>
              <dt>Net</dt><dd>{money(info.case.net)}</dd>
              <dt>Paid</dt><dd>{money(info.case.paid)}</dd>
              <dt>Due Paid</dt><dd>{money(info.case.duePaid)}</dd>
              <dt>Balance</dt><dd>{money(info.case.balance)}</dd>
              <dt>Already Refunded</dt><dd>{money(info.totalRefunded)}</dd>
              <dt>Refundable</dt><dd><strong>{money(info.refundable)}</strong></dd>
            </dl>
            <label>
              Refund Amount*
              <input
                type="number" min="0" step="0.01" value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Enter amount to refund"
                aria-label="Refund Amount"
              />
            </label>
            <label>
              Payment Mode
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label>
              Reason
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for refund (optional)" />
            </label>
            {overRefund && <p className="error">Refund cannot be more than the refundable amount.</p>}
            {info.refunds.length > 0 && (
              <>
                <h3>Refund History</h3>
                <table className="table">
                  <thead><tr><th>Amount</th><th>Mode</th><th>Reason</th><th>Refunded By</th><th>Date</th></tr></thead>
                  <tbody>
                    {info.refunds.map((r) => (
                      <tr key={r.id}>
                        <td>{money(r.amount)}</td><td>{r.paymentMode}</td><td>{r.reason || '—'}</td>
                        <td>{r.refundedBy || '—'}</td><td>{new Date(r.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </>
        ) : <p>Loading refund details…</p>}
        {error && <p className="error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn-primary" disabled={saving || overRefund || !info || info.refundable <= 0} onClick={() => void confirm()}>
            {saving ? 'Saving…' : 'Confirm Refund'}
          </button>
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
