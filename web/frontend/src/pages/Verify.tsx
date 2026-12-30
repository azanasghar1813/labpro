// Verification (/verify): clinical verification queue matching the
// reference 2-column layout — Refresh button, live search, Show/Hide Columns
// menu, sortable blue-header table, expandable test rows, Verify action,
// pagination, and right-hand Collection Point filter sidebar.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, fmtDateTime, filtersToQuery, type CaseRow, type Filters } from '../clinical';
import { useLookups } from '../components/CaseFilters';

type ColKey =
  | 'caseMrn' | 'patientName' | 'ageGender' | 'entryDate' | 'collectionPoint'
  | 'phone' | 'panel' | 'consultant' | 'status' | 'action';

const COLUMN_DEFS: { key: ColKey; label: string; defaultOn: boolean; sortable?: boolean }[] = [
  { key: 'caseMrn', label: 'Case ID / MRN', defaultOn: true, sortable: true },
  { key: 'patientName', label: 'Patient Name', defaultOn: true, sortable: true },
  { key: 'ageGender', label: 'Age / Gender', defaultOn: true, sortable: true },
  { key: 'entryDate', label: 'Entry Date', defaultOn: true, sortable: true },
  { key: 'collectionPoint', label: 'Collection Point', defaultOn: true, sortable: true },
  { key: 'phone', label: 'Phone', defaultOn: false, sortable: true },
  { key: 'panel', label: 'Panel', defaultOn: false, sortable: true },
  { key: 'consultant', label: 'Consultant', defaultOn: false, sortable: true },
  { key: 'status', label: 'Status', defaultOn: false, sortable: true },
  { key: 'action', label: 'Action', defaultOn: true, sortable: false },
];

export default function Verify() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [quickText, setQuickText] = useState('');
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState<number | null>(null);
  const { lookups } = useLookups();

  const [showCols, setShowCols] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>(() => {
    const init = {} as Record<ColKey, boolean>;
    for (const col of COLUMN_DEFS) init[col.key] = col.defaultOn;
    return init;
  });
  const [sortKey, setSortKey] = useState<ColKey>('entryDate');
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
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/verify?${filtersToQuery(f)}`);
      if (seq !== reqSeq.current) return;
      setCases(d.cases);
      setTotal(d.total);
      setPage(1);
    } catch (err) {
      if (seq !== reqSeq.current) return;
      setError(err instanceof ApiError ? err.message : 'Could not load cases awaiting verification.');
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(filters), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  async function verifyCase(c: CaseRow) {
    if (!expanded.has(c.case_id)) { toggle(c.case_id); return; }
    if (!window.confirm(`Release reviewed results for ${c.full_name} / ${c.case_id}? Results will be locked.`)) return;
    setError(''); setToast(''); setVerifying(c.id);
    try {
      await api.post<{ message: string }>(`/cases/${c.id}/verify`, {revision:c.result_revision});
      setToast(`Case ${c.case_id} verified — status is now READY.`);
      await load(filters);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not verify the case.');
    } finally {
      setVerifying(null);
    }
  }

  const toggle = (caseId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(caseId)) next.delete(caseId); else next.add(caseId);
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

  const sorted = useMemo(() => {
    const arr = [...cases];
    const dir = sortDir === 'asc' ? 1 : -1;
    const val = (c: CaseRow, key: ColKey): string | number => {
      switch (key) {
        case 'caseMrn': return c.case_id;
        case 'patientName': return c.full_name || '';
        case 'ageGender': return Number(c.age) || 0;
        case 'entryDate': return new Date(c.created_at).getTime() || 0;
        case 'collectionPoint': return c.collection_point || '';
        case 'phone': return c.phone || '';
        case 'panel': return c.panel || '';
        case 'consultant': return c.consultant || '';
        case 'status': return c.status || '';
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
  }, [cases, sortKey, sortDir]);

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
    <div className="vf-layout">
      <div className="sr-card">
        <div className="qs-header-row">
          <h2 className="qs-heading" style={{ borderBottom: 'none', paddingBottom: 0, marginBottom: 0 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 7 17l-5-5" />
              <path d="m22 10-7.5 7.5L13 16" />
            </svg>
            Verification
          </h2>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => void load(filters)}>
              ↻ Refresh
            </button>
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
              onChange={(e) => {
                const v = e.target.value;
                setQuickText(v);
                setFilters((prev) => ({ ...prev, quick: v.trim() || undefined }));
              }}
              placeholder="Search..."
              aria-label="Search verification queue"
            />
            <span className="qs-count">
              {loading ? 'Loading…' : `${from}-${to} of ${total}`}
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
                  <th style={{ width: 34 }}></th>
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
                  paged.map((c) => (
                    <Fragment key={c.id}>
                      <tr>
                        <td>
                          <button
                            type="button"
                            className="btn-outline"
                            style={{ padding: '0.15rem 0.45rem', fontSize: '0.78rem' }}
                            onClick={() => toggle(c.case_id)}
                            aria-label={`Expand ${c.case_id}`}
                          >
                            {expanded.has(c.case_id) ? '−' : '+'}
                          </button>
                        </td>
                        {visibleCols.caseMrn && (
                          <td>
                            <strong>{c.case_id}</strong>
                            <div className="muted small">MRN {c.mrn}</div>
                          </td>
                        )}
                        {visibleCols.patientName && <td><strong>{c.full_name}</strong></td>}
                        {visibleCols.ageGender && <td>{c.age ? `${c.age}${c.age_unit || 'Y'}` : '—'} {c.gender || ''}</td>}
                        {visibleCols.entryDate && <td>{fmtDateTime(c.created_at)}</td>}
                        {visibleCols.collectionPoint && <td>{c.collection_point || '—'}</td>}
                        {visibleCols.phone && <td>{c.phone || '—'}</td>}
                        {visibleCols.panel && <td>{c.panel || '—'}</td>}
                        {visibleCols.consultant && <td>{c.consultant || '—'}</td>}
                        {visibleCols.status && <td>{c.status}</td>}
                        {visibleCols.action && (
                          <td>
                            <span className="action-buttons">
                              <button
                                type="button"
                                className="btn-primary"
                                disabled={verifying === c.id}
                                onClick={() => void verifyCase(c)}
                              >
                                {verifying === c.id ? 'Releasing...' : expanded.has(c.case_id) ? 'Verify and release' : 'Review'}
                              </button>
                            </span>
                          </td>
                        )}
                      </tr>
                      {expanded.has(c.case_id) && (
                        <tr className="expanded-row">
                          <td colSpan={activeCols.length + 1}>
                            <table className="table" style={{ marginTop: 0 }}>
                              <thead><tr><th>Test</th><th>Pattern</th><th>Result</th><th>Flag</th><th>Status</th></tr></thead>
                              <tbody>
                                {c.tests.map((t) => (
                                  <tr key={t.id}>
                                    <td>{t.test_name}</td>
                                    <td>{t.pattern}</td>
                                    <td>{t.parameters?.length ? t.parameters.map(p=><div key={p.name} className={p.flag ? 'flag-out' : ''}>{p.name} <strong>{p.result_value} {p.units}</strong> {p.flag} {p.comments}</div>) : t.result_value}</td>
                                    <td className={t.flag ? 'flag-out' : ''}>{t.parameters?.length ? t.parameters.filter(p=>p.flag).length+' flagged' : t.flag || 'NORMAL'}</td>
                                    <td>{t.status}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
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

      <aside className="vf-filters-card">
        <div className="vf-filters-head">
          <span>FILTERS</span>
          <button
            type="button"
            className="vf-reset-btn"
            title="Reset filters"
            aria-label="Reset filters"
            onClick={() => {
              setQuickText('');
              setFilters(EMPTY_FILTERS);
            }}
          >
            ↺
          </button>
        </div>
        <label className="bk-field">
          <span>Collection Point</span>
          <select
            value={filters.collectionPointId}
            onChange={(e) => setFilters((prev) => ({ ...prev, collectionPointId: e.target.value }))}
          >
            <option value="">All collection points</option>
            {lookups?.collectionPoints.map((cp) => (
              <option key={cp.id} value={cp.id}>{cp.name}</option>
            ))}
          </select>
        </label>
      </aside>
    </div>
  );
}
