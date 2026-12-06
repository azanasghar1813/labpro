// Delete Lab Data (Appendix A: /delete-lab-data redirected to "Coming Soon"
// in the original and no deletion UI existed). This is a REAL screen:
// an Admin-only, explicitly confirmed purge of this lab's own data.
// Two scopes: Clinical (cases, patients, payments, refunds) or All
// (clinical plus expenses, inventory, tickets, vendors, analysers).
// Operators, lab settings and the lab itself are never deleted, so the lab
// can always sign back in afterwards. Every deletion is audit-logged.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Counts {
  cases: number; patients: number; payments: number; refunds: number;
  expenses: number; inventoryItems: number; tickets: number; vendors: number; analysers: number;
}

export default function DeleteLabData() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [scope, setScope] = useState<'clinical' | 'all'>('clinical');
  const [confirmText, setConfirmText] = useState('');
  const [labName, setLabName] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ counts: Counts }>('/delete-lab-data/summary');
      setCounts(d.counts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load data summary.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function doDelete() {
    setBusy(true); setError('');
    try {
      const d = await api.post<{ message: string }>('/delete-lab-data', { scope, confirmText, labName });
      setToast(d.message);
      setShowConfirm(false); setConfirmText(''); setLabName('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Deletion failed.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Delete Lab Data</h2>
      <PageMessages toast={toast} error={error} />
      <p className="muted">
        Permanently delete this lab&apos;s data. <strong>This cannot be undone.</strong> Download a
        backup from the Backup / Restore screen first. Operators, lab settings and the lab itself
        are never deleted.
      </p>
      {loading ? <p>Loading data summary…</p> : counts && (
        <div className="card form-section">
          <h3>Data currently held</h3>
          <dl className="saved-grid">
            <dt>Cases</dt><dd>{counts.cases}</dd>
            <dt>Patients</dt><dd>{counts.patients}</dd>
            <dt>Payments</dt><dd>{counts.payments}</dd>
            <dt>Refunds</dt><dd>{counts.refunds}</dd>
            <dt>Expenses</dt><dd>{counts.expenses}</dd>
            <dt>Inventory Items</dt><dd>{counts.inventoryItems}</dd>
            <dt>Support Tickets</dt><dd>{counts.tickets}</dd>
            <dt>Vendors</dt><dd>{counts.vendors}</dd>
            <dt>Analysers</dt><dd>{counts.analysers}</dd>
          </dl>
        </div>
      )}
      <div className="card form-section">
        <h3>What to delete</h3>
        <label className="checkbox-row">
          <input type="radio" name="scope" checked={scope === 'clinical'} onChange={() => setScope('clinical')} />
          Clinical only — cases, patients, payments and refunds
        </label>
        <label className="checkbox-row">
          <input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} />
          All lab data — clinical plus expenses, inventory, tickets, vendors and analysers
        </label>
        <div className="form-actions">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => setShowConfirm(true)}>Delete Lab Data</button>
        </div>
      </div>

      {showConfirm && (
        <Modal title="Confirm Permanent Deletion">
          <p>
            This will permanently delete {scope === 'clinical' ? 'all clinical data (cases, patients, payments, refunds)' : 'ALL lab data (clinical, expenses, inventory, tickets, vendors, analysers)'}.
            Type <strong>DELETE</strong> and the exact lab name to confirm.
          </p>
          <label>Type DELETE
            <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="DELETE" />
          </label>
          <label>Lab Name (exactly as shown in Lab Setting)
            <input value={labName} onChange={(e) => setLabName(e.target.value)} placeholder="e.g. Tayyaba Medical Centre & Clinical Laboratory" />
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy || confirmText.trim() !== 'DELETE' || !labName.trim()} onClick={() => void doDelete()}>
              {busy ? 'Deleting…' : 'Yes, Delete Permanently'}
            </button>
            <button type="button" className="btn-outline" onClick={() => setShowConfirm(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
