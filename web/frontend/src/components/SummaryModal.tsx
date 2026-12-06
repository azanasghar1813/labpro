// Summary → Generate export (§3.3): Report Type "General Data", Period
// (From/To dates), Group By Date. Generate produces a 1-page server-side
// PDF listing the cases in the period (patient/test, Total, Discount,
// Net, Paid, Due), Sub Total / Total rows, Cash Received, Online Payment
// 0, "Generated on <date time>" footer. The download works with no
// agent running.
import { useState } from 'react';
import { ApiError, downloadPost } from '../api';

function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function SummaryModal({ onClose }: { onClose: () => void }) {
  const today = todayIso();
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function generate() {
    setError(''); setNotice('');
    if (!dateFrom || !dateTo) { setError('Period From and To dates are required.'); return; }
    if (dateFrom > dateTo) { setError('Period From must be on or before To.'); return; }
    setBusy(true);
    try {
      await downloadPost('/summary/generate', { reportType: 'General Data', dateFrom, dateTo, groupBy: 'Date' }, `summary-${dateFrom}-to-${dateTo}.pdf`);
      setNotice('Summary PDF downloaded.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Summary export failed.');
    } finally {
      setBusy(false);
    }
  }

  // downloadPost (POST download) lives in api.ts; the Summary export
  // uses it above.

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Summary">
      <div className="modal">
        <h2>Summary</h2>
        <label>
          Report Type
          <select value="General Data" disabled aria-label="Report Type">
            <option value="General Data">General Data</option>
          </select>
        </label>
        <label>
          Period From
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        </label>
        <label>
          Period To
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </label>
        <label>
          Group By
          <select value="Date" disabled aria-label="Group By">
            <option value="Date">Date</option>
          </select>
        </label>
        {error && <p className="error">{error}</p>}
        {notice && <p className="toast ok" role="status">{notice}</p>}
        <div className="form-actions">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void generate()}>
            {busy ? 'Generating…' : 'Generate'}
          </button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
