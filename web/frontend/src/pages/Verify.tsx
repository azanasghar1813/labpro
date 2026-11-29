// Verification (/verify, §3.6): same filter set as Search; lists only
// cases whose results are all saved but not yet verified. With Skip
// Verification ON this is correctly empty ("No records found"). Verifying
// a case moves it to READY.
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, fmtDateTime, filtersToQuery, type CaseRow, type Filters } from '../clinical';
import CaseFilters from '../components/CaseFilters';

export default function Verify() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(true);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState<number | null>(null);

  const load = useCallback(async (f: Filters) => {
    setLoading(true);
    setError('');
    try {
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/verify?${filtersToQuery(f)}`);
      setCases(d.cases); setTotal(d.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load cases awaiting verification.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(filters), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  async function verifyCase(c: CaseRow) {
    setError(''); setToast(''); setVerifying(c.id);
    try {
      await api.post<{ message: string }>(`/cases/${c.id}/verify`, {});
      setToast(`Case ${c.case_id} verified — status is now READY.`);
      await load(filters);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not verify the case.');
    } finally {
      setVerifying(null);
    }
  }

  return (
    <div>
      <h2>Verification</h2>
      <CaseFilters
        filters={filters} onChange={setFilters} onRefresh={() => void load(filters)}
        showFilters={showFilters} onToggleFilters={() => setShowFilters((s) => !s)}
      />
      {toast && <p className="toast ok" role="status">{toast}</p>}
      {error && <p className="error">{error}</p>}
      <p className="muted">{loading ? 'Loading…' : `${total} record${total === 1 ? '' : 's'} found`}</p>
      {cases.length === 0 && !loading ? (
        <p>No records found.</p>
      ) : (
        <table className="table">
          <thead>
            <tr><th>Case ID</th><th>Date &amp; Time</th><th>Patient</th><th>Collection Point</th><th>Panel</th><th>Consultant</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c.id}>
                <td>{c.case_id}</td>
                <td>{fmtDateTime(c.created_at)}</td>
                <td>{c.full_name}</td>
                <td>{c.collection_point ?? '—'}</td>
                <td>{c.panel ?? '—'}</td>
                <td>{c.consultant ?? '—'}</td>
                <td>{c.status}</td>
                <td>
                  <button type="button" className="btn-primary" disabled={verifying === c.id} onClick={() => void verifyCase(c)}>
                    {verifying === c.id ? 'Verifying…' : 'Verify'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
