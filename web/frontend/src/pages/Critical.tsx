// Critical (/critical): saved results outside their Normal Range —
// matching the reference UI with Export PDF, Print, toggleable right-hand
// FILTERS sidebar (Date Range From/To + Apply/Cancel), live search, Columns
// menu, sortable blue-header table, blue + expand rows, and ResultEntryModal.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, flagLabel, fmtDateTime, filtersToQuery, rangeText, type Filters } from '../clinical';
import { useLookups } from '../components/CaseFilters';
import ResultEntryModal from '../components/ResultEntryModal';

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

type ColKey =
  | 'caseId' | 'patientName' | 'testName' | 'result' | 'normalRange'
  | 'reportingTime' | 'flag' | 'consultant' | 'collectionPoint' | 'panel' | 'phone' | 'action';

const COLUMN_DEFS: { key: ColKey; label: string; defaultOn: boolean; sortable?: boolean }[] = [
  { key: 'caseId', label: 'Case ID/MRN', defaultOn: true, sortable: true },
  { key: 'patientName', label: 'Patient Name', defaultOn: true, sortable: true },
  { key: 'testName', label: 'Test Name', defaultOn: true, sortable: true },
  { key: 'result', label: 'Result', defaultOn: true, sortable: true },
  { key: 'normalRange', label: 'Normal Range', defaultOn: true, sortable: false },
  { key: 'reportingTime', label: 'Reporting Time', defaultOn: true, sortable: true },
  { key: 'flag', label: 'Flag', defaultOn: true, sortable: true },
  { key: 'consultant', label: 'Consultant', defaultOn: true, sortable: true },
  { key: 'collectionPoint', label: 'Collection Point', defaultOn: false, sortable: true },
  { key: 'panel', label: 'Panel', defaultOn: false, sortable: true },
  { key: 'phone', label: 'Phone', defaultOn: false, sortable: true },
  { key: 'action', label: 'Action', defaultOn: true, sortable: false },
];

export default function Critical() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [quickText, setQuickText] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [rows, setRows] = useState<CriticalRow[]>([]);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [editingTestId, setEditingTestId] = useState<number | null>(null);
  const { lookups } = useLookups();

  const [showCols, setShowCols] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>(() => {
    const init = {} as Record<ColKey, boolean>;
    for (const col of COLUMN_DEFS) init[col.key] = col.defaultOn;
    return init;
  });
  const [sortKey, setSortKey] = useState<ColKey>('reportingTime');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const reqSeq = useRef(0);
  const colsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (colsRef.current && !colsRef.current.contains(e.target as Node)) {
        setShowCols(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const load = useCallback(async (f: Filters) => {
    const seq = ++reqSeq.current;
    setLoading(true);
    setError('');
    try {
      const d = await api.get<{ total: number; rows: CriticalRow[] }>(`/critical?${filtersToQuery(f)}`);
      if (seq !== reqSeq.current) return;
      setRows(d.rows);
      setTotal(d.total);
      setPage(1);
    } catch (err) {
      if (seq !== reqSeq.current) return;
      setError(err instanceof ApiError ? err.message : 'Could not load critical results.');
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filters);
  }, [filters, load]);

  const toggle = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleCol = (key: ColKey) => {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSort = (key: ColKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
  };

  const filtered = useMemo(() => {
    const q = quickText.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      r.case_id.toLowerCase().includes(q)
      || (r.full_name || '').toLowerCase().includes(q)
      || (r.test_name || '').toLowerCase().includes(q)
      || (r.parameter || '').toLowerCase().includes(q)
      || (r.consultant || '').toLowerCase().includes(q)
      || (r.flag || '').toLowerCase().includes(q),
    );
  }, [rows, quickText]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    const dir = sortDir === 'asc' ? 1 : -1;
    const val = (r: CriticalRow, key: ColKey): string | number => {
      switch (key) {
        case 'caseId': return r.case_id;
        case 'patientName': return r.full_name || '';
        case 'testName': return r.parameter || r.test_name || '';
        case 'result': {
          const n = Number(r.result_value);
          return r.result_value !== null && r.result_value !== '' && Number.isFinite(n) ? n : (r.result_value || '');
        }
        case 'reportingTime': return new Date(r.entered_at || r.created_at).getTime() || 0;
        case 'flag': return r.flag || '';
        case 'consultant': return r.consultant || '';
        case 'collectionPoint': return r.collection_point || '';
        case 'panel': return r.panel || '';
        case 'phone': return r.phone || '';
        default: return '';
      }
    };
    arr.sort((a, b) => {
      const va = val(a, sortKey);
      const vb = val(b, sortKey);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb)) * dir;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pages);
  const paged = useMemo(
    () => sorted.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sorted, safePage, pageSize],
  );
  const from = sorted.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(sorted.length, safePage * pageSize);
  const activeCols = COLUMN_DEFS.filter((c) => visibleCols[c.key]);

  return (
    <div className={showFilters ? 'vf-layout' : 'sr-page'}>
      <div className="sr-card">
        <div className="qs-header-row">
          <h2 className="qs-heading" style={{ borderBottom: 'none', paddingBottom: 0, marginBottom: 0 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            Critical
          </h2>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => window.print()}>
              Export PDF
            </button>
            <button type="button" className="btn-outline" onClick={() => window.print()}>
              Print
            </button>
            {!showFilters && (
              <button
                type="button"
                className="qs-filter-btn"
                onClick={() => setShowFilters(true)}
              >
                Show Filters
              </button>
            )}
          </div>
        </div>

        {toast && <p className="toast ok" role="status">{toast}</p>}
        {error && <p className="error">{error}</p>}

        <div className="qs-toolbar">
          <div className="qs-toolbar-left">
            <input
              type="search"
              className="qs-input"
              value={quickText}
              onChange={(e) => { setQuickText(e.target.value); setPage(1); }}
              placeholder="Search..."
              aria-label="Search critical results"
            />
            <span className="qs-count">
              {loading ? 'Loading…' : `${from}-${to} of ${quickText.trim() ? sorted.length : total}`}
            </span>
          </div>

          <div className="qs-cols-wrap" ref={colsRef}>
            <button
              type="button"
              className="btn-outline"
              onClick={() => setShowCols((s) => !s)}
            >
              Columns ⌄
            </button>
            {showCols && (
              <div className="qs-cols-menu sr-cols-menu">
                <div className="qs-cols-title">SHOW/HIDE COLUMNS</div>
                <div className="qs-cols-list">
                  {COLUMN_DEFS.map((col) => (
                    <label key={col.key} className="qs-col-item">
                      <input
                        type="checkbox"
                        checked={visibleCols[col.key]}
                        onChange={() => toggleCol(col.key)}
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="qs-table-card">
          <div className="qs-table-scroll">
            <table className="qs-table">
              <thead>
                <tr>
                  <th style={{ width: 38 }}></th>
                  {activeCols.map((col) => (
                    <th key={col.key}>
                      {col.sortable ? (
                        <button
                          type="button"
                          className="qs-th-sort"
                          onClick={() => toggleSort(col.key)}
                        >
                          <span>{col.label}</span>
                          <span className="qs-sort-arrows">
                            {sortKey === col.key ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                          </span>
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 ? (
                  <tr>
                    <td colSpan={activeCols.length + 1} className="qs-empty">
                      <div className="qs-empty-inner">
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
                          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z" />
                        </svg>
                        <span>{loading ? 'Loading records…' : 'No records found'}</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paged.map((r) => (
                    <Fragment key={r.result_id}>
                      <tr>
                        <td>
                          <button
                            type="button"
                            className="crit-expand-btn"
                            onClick={() => toggle(r.result_id)}
                            aria-label={`Expand ${r.parameter}`}
                          >
                            {expanded.has(r.result_id) ? '−' : '+'}
                          </button>
                        </td>
                        {visibleCols.caseId && <td><strong>{r.case_id}</strong></td>}
                        {visibleCols.patientName && <td><strong>{r.full_name}</strong></td>}
                        {visibleCols.testName && <td>{r.parameter || r.test_name}</td>}
                        {visibleCols.result && <td><strong>{r.result_value}</strong></td>}
                        {visibleCols.normalRange && <td>{rangeText(r.ref_min, r.ref_max, r.units)}</td>}
                        {visibleCols.reportingTime && <td>{fmtDateTime(r.entered_at || r.created_at)}</td>}
                        {visibleCols.flag && (
                          <td className={/critical|high|low/i.test(r.flag || '') ? 'flag-out' : undefined}>
                            {flagLabel(r.flag)}
                          </td>
                        )}
                        {visibleCols.consultant && <td>{r.consultant ?? '—'}</td>}
                        {visibleCols.collectionPoint && <td>{r.collection_point ?? '—'}</td>}
                        {visibleCols.panel && <td>{r.panel ?? '—'}</td>}
                        {visibleCols.phone && <td>{r.phone ?? '—'}</td>}
                        {visibleCols.action && (
                          <td>
                            <span className="action-buttons">
                              <button
                                type="button"
                                className="btn-outline"
                                onClick={() => setEditingTestId(r.case_test_id)}
                                title="Edit result"
                              >
                                Edit
                              </button>
                            </span>
                          </td>
                        )}
                      </tr>
                      {expanded.has(r.result_id) && (
                        <tr className="expanded-row">
                          <td colSpan={activeCols.length + 1}>
                            <dl className="saved-grid" style={{ margin: '0.4rem 0' }}>
                              <dt>Test</dt><dd>{r.test_name}</dd>
                              <dt>Parameter</dt><dd>{r.parameter}</dd>
                              <dt>Case Status</dt><dd>{r.status}</dd>
                              <dt>Collection Point</dt><dd>{r.collection_point ?? '—'}</dd>
                              <dt>Panel</dt><dd>{r.panel ?? '—'}</dd>
                              <dt>Consultant</dt><dd>{r.consultant ?? '—'}</dd>
                              <dt>Contact</dt><dd>{r.phone ?? '—'}</dd>
                              <dt>Critical Low</dt><dd>{r.min_critical ?? '—'}</dd>
                              <dt>Critical High</dt><dd>{r.max_critical ?? '—'}</dd>
                              <dt>Comments</dt><dd>{r.comments ?? '—'}</dd>
                            </dl>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="qs-footer">
            <span>Showing {pageSize} records per page</span>
            <div className="qs-pager">
              <button
                type="button"
                className="btn-outline"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ‹ Prev
              </button>
              <span className="qs-page-num">
                {sorted.length === 0 ? '1 / 0' : `${safePage} / ${pages}`}
              </span>
              <button
                type="button"
                className="btn-outline"
                disabled={safePage >= pages || sorted.length === 0}
                onClick={() => setPage((p) => Math.min(pages, p + 1))}
              >
                Next ›
              </button>
              <select
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                aria-label="Records per page"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>{n} / page</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {showFilters && (
        <aside className="vf-filters-card">
          <div className="vf-filters-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <button
                type="button"
                className="qs-filter-btn"
                style={{ padding: '0.2rem 0.45rem', fontSize: '0.78rem' }}
                onClick={() => setShowFilters(false)}
                aria-label="Close filters"
              >
                ×
              </button>
              FILTERS
            </span>
            <button
              type="button"
              className="vf-reset-btn"
              title="Reset filters"
              aria-label="Reset filters"
              onClick={() => {
                setQuickText('');
                setDraft(EMPTY_FILTERS);
                setFilters(EMPTY_FILTERS);
              }}
            >
              ↺
            </button>
          </div>

          <div className="wl-filter-group">
            <span className="wl-group-label">DATE RANGE</span>
            <label className="bk-field">
              <span>From</span>
              <input
                type="date"
                value={draft.dateFrom}
                onChange={(e) => setDraft((prev) => ({ ...prev, dateFrom: e.target.value }))}
              />
            </label>
            <label className="bk-field">
              <span>To</span>
              <input
                type="date"
                value={draft.dateTo}
                onChange={(e) => setDraft((prev) => ({ ...prev, dateTo: e.target.value }))}
              />
            </label>
          </div>

          <div className="wl-filter-group">
            <label className="bk-field">
              <span>Collection Point</span>
              <select
                value={draft.collectionPointId}
                onChange={(e) => setDraft((prev) => ({ ...prev, collectionPointId: e.target.value }))}
              >
                <option value="">All collection points</option>
                {lookups?.collectionPoints.map((cp) => (
                  <option key={cp.id} value={cp.id}>{cp.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="vf-filter-footer">
            <button
              type="button"
              className="btn-outline"
              onClick={() => {
                setDraft(filters);
                setShowFilters(false);
              }}
            >
              CANCEL
            </button>
            <button
              type="button"
              className="qs-filter-btn"
              onClick={() => setFilters(draft)}
            >
              APPLY
            </button>
          </div>
        </aside>
      )}

      {editingTestId !== null && (
        <ResultEntryModal
          caseTestId={editingTestId}
          lookups={lookups}
          onClose={() => setEditingTestId(null)}
          onSaved={() => { setToast('Result updated.'); void load(filters); }}
        />
      )}
    </div>
  );
}
