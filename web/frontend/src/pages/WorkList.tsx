// WorkList (/worklist, §3.9): Date From/To, Collection Point, Panel,
// Test, Status (ALL / Pending / Verification / Ready / Printed).
// Table: Case ID / Date & Time / Patient / Collection Point / Panel /
// Consultant / Test(s) / Status. A case visibly moves PENDING → READY
// here after its results are entered.
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, fmtDateTime, filtersToQuery, type CaseRow, type Filters } from '../clinical';
import CaseFilters from '../components/CaseFilters';

export default function WorkList() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(true);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (f: Filters) => {
    setLoading(true);
    setError('');
    try {
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/worklist?${filtersToQuery(f)}`);
      setCases(d.cases); setTotal(d.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the worklist.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(filters), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  return (
    <div>
      <h2>WorkList</h2>
      <CaseFilters
        filters={filters} onChange={setFilters} onRefresh={() => void load(filters)}
        variant="worklist" showFilters={showFilters} onToggleFilters={() => setShowFilters((s) => !s)}
      />
      {error && <p className="error">{error}</p>}
      <p className="muted">{loading ? 'Loading…' : `${total} record${total === 1 ? '' : 's'} found`}</p>
      {cases.length === 0 && !loading ? (
        <p>No records found.</p>
      ) : (
        <table className="table">
          <thead>
            <tr><th>Case ID</th><th>Date &amp; Time</th><th>Patient</th><th>Collection Point</th><th>Panel</th><th>Consultant</th><th>Test(s)</th><th>Status</th></tr>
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
                <td>{c.tests.map((t) => t.test_name).join(', ')}</td>
                <td>{c.worklistStatus ?? c.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
