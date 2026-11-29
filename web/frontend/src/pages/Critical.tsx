// Critical (/critical, §3.10): same filter set as Search; lists saved
// results outside their Normal Range (LOW / HIGH / CRITICAL_LOW /
// CRITICAL_HIGH). Expanding a row shows the parameter details. An
// in-range result never appears here.
import { Fragment, useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, flagLabel, fmtDateTime, filtersToQuery, rangeText, type Filters } from '../clinical';
import CaseFilters from '../components/CaseFilters';

interface CriticalRow {
  result_id: number; result_value: string | null; flag: string; comments: string | null;
  entered_at: string; parameter: string; units: string | null;
  ref_min: number | null; ref_max: number | null;
  min_critical: number | null; max_critical: number | null;
  case_test_id: number; test_name: string; pattern: string;
  case_db_id: number; case_id: string; created_at: string; status: string;
  full_name: string; phone: string | null;
  collection_point: string | null; panel: string | null; consultant: string | null;
}

export default function Critical() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(true);
  const [rows, setRows] = useState<CriticalRow[]>([]);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (f: Filters) => {
    setLoading(true);
    setError('');
    try {
      const d = await api.get<{ total: number; rows: CriticalRow[] }>(`/critical?${filtersToQuery(f)}`);
      setRows(d.rows); setTotal(d.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load critical results.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(filters), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const toggle = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  return (
    <div>
      <h2>Critical</h2>
      <CaseFilters
        filters={filters} onChange={setFilters} onRefresh={() => void load(filters)}
        showFilters={showFilters} onToggleFilters={() => setShowFilters((s) => !s)}
      />
      {error && <p className="error">{error}</p>}
      <p className="muted">{loading ? 'Loading…' : `${total} critical result${total === 1 ? '' : 's'} found`}</p>
      {rows.length === 0 && !loading ? (
        <p>No records found.</p>
      ) : (
        <table className="table">
          <thead>
            <tr><th></th><th>Case ID</th><th>Date &amp; Time</th><th>Patient</th><th>Test</th><th>Parameter</th><th>Result</th><th>Units</th><th>Normal Range</th><th>Flag</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.result_id}>
                <tr>
                  <td><button type="button" className="btn-outline" onClick={() => toggle(r.result_id)} aria-label={`Expand ${r.parameter}`}>{expanded.has(r.result_id) ? '−' : '+'}</button></td>
                  <td>{r.case_id}</td>
                  <td>{fmtDateTime(r.created_at)}</td>
                  <td>{r.full_name}</td>
                  <td>{r.test_name}</td>
                  <td>{r.parameter}</td>
                  <td>{r.result_value}</td>
                  <td>{r.units ?? '—'}</td>
                  <td>{rangeText(r.ref_min, r.ref_max, r.units)}</td>
                  <td className="flag-out">{flagLabel(r.flag)}</td>
                </tr>
                {expanded.has(r.result_id) && (
                  <tr className="expanded-row">
                    <td colSpan={10}>
                      <dl className="saved-grid">
                        <dt>Case Status</dt><dd>{r.status}</dd>
                        <dt>Collection Point</dt><dd>{r.collection_point ?? '—'}</dd>
                        <dt>Panel</dt><dd>{r.panel ?? '—'}</dd>
                        <dt>Consultant</dt><dd>{r.consultant ?? '—'}</dd>
                        <dt>Contact</dt><dd>{r.phone ?? '—'}</dd>
                        <dt>Critical Low</dt><dd>{r.min_critical ?? '—'}</dd>
                        <dt>Critical High</dt><dd>{r.max_critical ?? '—'}</dd>
                        <dt>Comments</dt><dd>{r.comments ?? '—'}</dd>
                        <dt>Entered At</dt><dd>{fmtDateTime(r.entered_at)}</dd>
                      </dl>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
