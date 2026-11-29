// Pay Dues modal (§3.2/§3.30 walkthrough): shows Balance, Total, Net and
// Paid; entering a Due Received amount auto-updates the shown Balance
// live (Balance 500, enter 500 → Balance 0). Confirm Payment records the
// payment server-side; overpayment is rejected with a real error.
import { useState } from 'react';
import { ApiError, api } from '../api';
import { PAYMENT_MODES, money, type CaseRow } from '../clinical';

export default function PayDuesModal({ caseRow, onClose, onPaid }: {
  caseRow: CaseRow; onClose: () => void; onPaid: (message: string) => void;
}) {
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('Cash');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const dueReceived = Number(amount) || 0;
  const liveBalance = Math.max(0, Number(caseRow.balance) - dueReceived);
  const overpaid = dueReceived > Number(caseRow.balance);

  async function confirm() {
    setError('');
    if (!amount || dueReceived <= 0) { setError('Due Received amount must be greater than 0.'); return; }
    if (overpaid) { setError(`Due Received (Rs ${dueReceived.toFixed(2)}) cannot be more than the outstanding Balance (Rs ${Number(caseRow.balance).toFixed(2)}).`); return; }
    setSaving(true);
    try {
      const d = await api.post<{ message: string }>(`/cases/${encodeURIComponent(caseRow.case_id)}/pay-dues`, { amount: dueReceived, paymentMode: mode });
      onPaid(d.message || 'Cash updated successfully');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record the payment.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Pay Dues">
      <div className="modal">
        <h2>Pay Dues — Case {caseRow.case_id}</h2>
        <p className="muted">{caseRow.full_name} (MRN {caseRow.mrn})</p>
        <dl className="saved-grid">
          <dt>Total</dt><dd>{money(caseRow.total)}</dd>
          <dt>Net</dt><dd>{money(caseRow.net)}</dd>
          <dt>Paid</dt><dd>{money(caseRow.paid)}</dd>
          <dt>Due Paid</dt><dd>{money(caseRow.due_paid)}</dd>
          <dt>Balance</dt><dd><strong>{money(liveBalance)}</strong></dd>
        </dl>
        <label>
          Due Received*
          <input
            type="number" min="0" step="0.01" value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Enter amount received"
            aria-label="Due Received"
          />
        </label>
        <label>
          Payment Mode
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        {overpaid && <p className="error">Due Received cannot be more than the outstanding Balance.</p>}
        {error && <p className="error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn-primary" disabled={saving || overpaid} onClick={() => void confirm()}>
            {saving ? 'Saving…' : 'Confirm Payment'}
          </button>
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
