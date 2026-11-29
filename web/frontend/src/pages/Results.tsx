// Results (/results, §3.5): same filter set as Search; expanding a row
// shows its tests with Edit Test, which opens the result-entry modal.
import { Fragment, useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, fmtDateTime, filtersToQuery, type CaseRow, type Filters } from '../clinical';
import CaseFilters, { useLookups } from '../components/CaseFilters';
import ReportPreviewModal from '../components/ReportPreviewModal';
import ResultEntryModal from '../components/ResultEntryModal';

export default function Results() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(true);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [editingTestId, setEditingTestId] = useState<number | null>(null);
  const [reportCaseId, setReportCaseId] = useState<string | null>(null);
  const { lookups } = useLookups();

  const load = useCallback(async (f: Filters) => {
    setLoading(true);
    setError('');
    try {
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/results?${filtersToQuery(f)}`);
      setCases(d.cases); setTotal(d.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load cases.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(filters), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const toggle = (caseId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(caseId)) next.delete(caseId); else next.add(caseId);
      return next;
    });
  };

  return (
    <div>
      <h2>Results</h2>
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
            <tr><th></th><th>Case ID</th><th>Date &amp; Time</th><th>Patient</th><th>Collection Point</th><th>Panel</th><th>Consultant</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <Fragment key={c.id}>
                <tr>
                  <td><button type="button" className="btn-outline" onClick={() => toggle(c.case_id)} aria-label={`Expand ${c.case_id}`}>{expanded.has(c.case_id) ? '−' : '+'}</button></td>
                  <td>{c.case_id}</td>
                  <td>{fmtDateTime(c.created_at)}</td>
                  <td>{c.full_name}</td>
                  <td>{c.collection_point ?? '—'}</td>
                  <td>{c.panel ?? '—'}</td>
                  <td>{c.consultant ?? '—'}</td>
                  <td>{c.status}</td>
                  <td>
                    <span className="action-buttons">
                      <button type="button" className="btn-outline" onClick={() => toggle(c.case_id)}>Tests</button>
                      <button
                        type="button" className="btn-outline" onClick={() => setReportCaseId(c.case_id)}
                        title={c.status === 'READY' || c.status === 'VERIFIED' || c.status === 'PRINTED' ? 'Report Preview' : 'No Test Ready to Print'}
                      >
                        Report Preview
                      </button>
                    </span>
                  </td>
                </tr>
                {expanded.has(c.case_id) && (
                  <tr className="expanded-row">
                    <td colSpan={9}>
                      <table className="table">
                        <thead><tr><th>Test</th><th>Collected</th><th>Urgent</th><th>Status</th><th>Actions</th></tr></thead>
                        <tbody>
                          {c.tests.map((t) => (
                            <tr key={t.id}>
                              <td>{t.test_name}</td>
                              <td>{t.is_collected ? 'Yes' : 'No'}</td>
                              <td>{t.is_urgent ? 'Yes' : 'No'}</td>
                              <td>{t.status}</td>
                              <td><button type="button" className="btn-primary" onClick={() => setEditingTestId(t.id)}>Edit Test</button></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      {editingTestId !== null && (
        <ResultEntryModal
          caseTestId={editingTestId}
          lookups={lookups}
          onClose={() => setEditingTestId(null)}
          onSaved={() => { setToast('Result saved successfully.'); void load(filters); }}
        />
      )}
      {reportCaseId && <ReportPreviewModal caseId={reportCaseId} onClose={() => setReportCaseId(null)} />}
    </div>
  );
}
