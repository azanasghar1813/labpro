// Phlebotomy (§3.4): when the lab's Enable Phlebotomy toggle (Lab Setting)
// is OFF, this screen shows only "Phlebotomy is disabled for this lab".
// When ON, it lists home-sample cases awaiting collection; Mark Collected
// records the collection (tests become Collected = Yes everywhere).
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { PageMessages } from './admin-common';

interface PhlebCase {
  id: number; caseId: string; createdAt: string; status: string;
  patientName: string; phone: string | null; address: string | null;
  homeSampleAddress: string | null; collectionPoint: string | null;
  uncollectedTests: number; totalTests: number; collected: boolean;
  collectedAt: string | null; collectedBy: string | null;
}
interface CollectionPoint { id: number; name: string }

export default function Phlebotomy() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const [cases, setCases] = useState<PhlebCase[]>([]);
  const [cps, setCps] = useState<CollectionPoint[]>([]);
  const [cpId, setCpId] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const q = cpId ? `?collectionPointId=${cpId}` : '';
      const d = await api.get<{ enabled: boolean; message?: string; cases: PhlebCase[]; collectionPoints?: CollectionPoint[] }>(`/phlebotomy${q}`);
      setEnabled(d.enabled);
      setMessage(d.message || '');
      setCases(d.cases || []);
      if (d.collectionPoints) setCps(d.collectionPoints);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load phlebotomy data.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, [cpId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function collect(c: PhlebCase) {
    setBusy(true); setError('');
    try {
      const d = await api.post<{ message: string }>(`/phlebotomy/${encodeURIComponent(c.caseId)}/collect`, {});
      setToast(d.message);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark the sample collected.');
    } finally { setBusy(false); }
  }

  if (loading) return <div><h2>Phlebotomy</h2><p>Loading…</p></div>;
  if (enabled === false) {
    return (
      <div>
        <h2>Phlebotomy</h2>
        <PageMessages toast={toast} error={error} />
        <p>Phlebotomy is disabled for this lab</p>
        <p className="muted">Enable it in Lab Setting (Lab tab — “Enable Phlebotomy”) to collect home samples from here.</p>
      </div>
    );
  }

  const pending = cases.filter((c) => !c.collected);
  const done = cases.filter((c) => c.collected);
  return (
    <div>
      <h2>Phlebotomy</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <label>Collection Point
          <select value={cpId} onChange={(e) => setCpId(e.target.value)}>
            <option value="">All Collection Points</option>
            {cps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <button type="button" className="btn-outline" onClick={() => void load()}>Refresh</button>
      </div>
      <p className="muted">{pending.length} home sample{pending.length === 1 ? '' : 's'} awaiting collection, {done.length} collected.</p>
      {cases.length === 0 ? <p>No home sample collections.</p> : (
        <table className="table">
          <thead><tr><th>Case ID</th><th>Date &amp; Time</th><th>Patient</th><th>Phone</th><th>Collection Point</th><th>Home Address</th><th>Tests</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c.id}>
                <td>{c.caseId}</td>
                <td>{new Date(c.createdAt).toLocaleString()}</td>
                <td>{c.patientName}</td>
                <td>{c.phone || '—'}</td>
                <td>{c.collectionPoint || '—'}</td>
                <td>{c.homeSampleAddress || c.address || '—'}</td>
                <td>{c.totalTests - c.uncollectedTests} / {c.totalTests} collected</td>
                <td>{c.collected ? `Collected${c.collectedBy ? ` by ${c.collectedBy}` : ''}${c.collectedAt ? ` — ${new Date(c.collectedAt).toLocaleString()}` : ''}` : 'Awaiting collection'}</td>
                <td>
                  {!c.collected && (
                    <button type="button" className="btn-outline" disabled={busy} onClick={() => void collect(c)}>Mark Collected</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
