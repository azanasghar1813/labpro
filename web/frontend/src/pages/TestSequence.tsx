// Test Sequence (§3.22): select a Collection Test, edit display
// numbers; a duplicate number is rejected with a clear message
// (the original shipped duplicates 13 and 15).
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { PageMessages } from './admin-common';

interface SubTest { id: number; taid: number; name: string; displayNumber: number }

export default function TestSequence() {
  const [tests, setTests] = useState<{ id: number; name: string }[]>([]);
  const [testId, setTestId] = useState('');
  const [rows, setRows] = useState<SubTest[]>([]);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    api.get<{ collectionTests: { id: number; name: string }[] }>('/test-sequence')
      .then((d) => setTests(d.collectionTests))
      .catch(() => setError('Could not load collection tests.'));
  }, []);

  async function load(id: string) {
    if (!id) { setRows([]); return; }
    setLoading(true); setEdits({});
    try {
      const d = await api.get<{ subTests: SubTest[] }>(`/test-sequence?testId=${id}`);
      setRows(d.subTests);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the test sequence.');
    } finally { setLoading(false); }
  }

  async function updateOrder(r: SubTest) {
    const raw = edits[r.id];
    const n = Number(raw);
    if (raw === undefined || raw === '' || !Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) {
      setError('Display number must be a whole number greater than 0.');
      return;
    }
    setBusyId(r.id); setError('');
    try {
      await api.put(`/test-sequence/${r.id}`, { displayNumber: n });
      setToast('Display order updated successfully.');
      await load(testId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update the display order.');
    } finally { setBusyId(null); }
  }

  return (
    <div>
      <h2>Test Sequence</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-bar">
        <label>Select Collection Test
          <select value={testId} onChange={(e) => { setTestId(e.target.value); void load(e.target.value); }}>
            <option value="">Select a collection test</option>
            {tests.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      </div>
      {!testId ? (
        <p>Select a collection test to view and update sub-test display order.</p>
      ) : loading ? <p>Loading sub-tests…</p> : rows.length === 0 ? <p>No sub-tests found for this test.</p> : (
        <>
          <p className="muted">{rows.length} sub-tests. Display numbers must be unique within this test.</p>
          <table className="table">
            <thead><tr><th>Test Name</th><th>Display Number</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const edited = edits[r.id];
                const changed = edited !== undefined && edited !== '' && Number(edited) !== r.displayNumber;
                return (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>
                      <input
                        type="number" min={1} step={1}
                        value={edited === undefined ? String(r.displayNumber) : edited}
                        onChange={(e) => setEdits({ ...edits, [r.id]: e.target.value })}
                        aria-label={`Display number for ${r.name}`}
                      />
                    </td>
                    <td>
                      <button type="button" className="btn-outline" disabled={!changed || busyId === r.id} onClick={() => void updateOrder(r)}>Update display order</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
