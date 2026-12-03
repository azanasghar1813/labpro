// Worklist (/worklist): 2-column layout matching the reference UI —
// Export PDF / Print, live search, Show/Hide Columns menu, sortable blue-header
// table, pagination, and right-hand FILTERS sidebar (Date Range, Collection Point,
// color-coded Status pills: Pending / Verification / Ready / Printed, Cancel / Apply).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, fmtDateTime, filtersToQuery, type CaseRow, type Filters } from '../clinical';
import { useLookups } from '../components/CaseFilters';

type ColKey =
  | 'caseMrn' | 'name' | 'phone' | 'testName' | 'bookingDate'
  | 'collectionPoint' | 'panel' | 'consultant' | 'status';

const COLUMN_DEFS: { key: ColKey; label: string; defaultOn: boolean; sortable?: boolean }[] = [
  { key: 'caseMrn', label: 'Case ID/MRN', defaultOn: true, sortable: true },
  { key: 'name', label: 'Name', defaultOn: true, sortable: true },
  { key: 'phone', label: 'Phone', defaultOn: true, sortable: true },
  { key: 'testName', label: 'Test Name', defaultOn: true, sortable: false },
  { key: 'bookingDate', label: 'Booking Date', defaultOn: true, sortable: true },
  { key: 'collectionPoint', label: 'Collection Point', defaultOn: false, sortable: true },
  { key: 'panel', label: 'Panel', defaultOn: false, sortable: true },
  { key: 'consultant', label: 'Consultant', defaultOn: false, sortable: true },
  { key: 'status', label: 'Status', defaultOn: true, sortable: true },
];

const STATUS_PILLS: { value: string; label: string; tone: string }[] = [
  { value: 'Pending', label: 'Pending', tone: 'wl-pill-pending' },
  { value: 'Verification', label: 'Verification', tone: 'wl-pill-verify' },
  { value: 'Ready', label: 'Ready', tone: 'wl-pill-ready' },
  { value: 'Printed', label: 'Printed', tone: 'wl-pill-printed' },
];

export default function WorkList() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [quickText, setQuickText] = useState('');
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { lookups } = useLookups();

  const [showCols, setShowCols] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>(() => {
    const init = {} as Record<ColKey, boolean>;
    for (const col of COLUMN_DEFS) init[col.key] = col.defaultOn;
    return init;
  });
  const [sortKey, setSortKey] = useState<ColKey>('bookingDate');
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
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/worklist?${filtersToQuery(f)}`);
      if (seq !== reqSeq.current) return;
      setCases(d.cases);
      setTotal(d.total);
      setPage(1);
    } catch (err) {
      if (seq !== reqSeq.current) return;
      setError(err instanceof ApiError ? err.message : 'Could not load the worklist.');
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filters);
  }, [filters, load]);

  const filtered = useMemo(() => {
    const q = quickText.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter((c) =>
      c.case_id.toLowerCase().includes(q)
      || (c.full_name || '').toLowerCase().includes(q)
      || (c.phone || '').toLowerCase().includes(q)
      || c.tests.some((t) => t.test_name.toLowerCase().includes(q)),
    );
  }, [cases, quickText]);

  const toggleCol = (key: ColKey) => {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSort = (key: ColKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
  };

  const sorted = useMemo(() => {
    const arr = [...filtered];
    const dir = sortDir === 'asc' ? 1 : -1;
    const val = (c: CaseRow, key: ColKey): string | number => {
      switch (key) {
        case 'caseMrn': return c.case_id;
        case 'name': return c.full_name || '';
        case 'phone': return c.phone || '';
        case 'bookingDate': return new Date(c.created_at).getTime() || 0;
        case 'collectionPoint': return c.collection_point || '';
        case 'panel': return c.panel || '';
        case 'consultant': return c.consultant || '';
        case 'status': return c.worklistStatus ?? c.status;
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
    <div className="vf-layout">
      <div className="sr-card">
        <div className="qs-header-row">
          <h2 className="qs-heading" style={{ borderBottom: 'none', paddingBottom: 0, marginBottom: 0 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="8" y1="6" x2="21" y2="6" />
              <line x1="8" y1="12" x2="21" y2="12" />
              <line x1="8" y1="18" x2="21" y2="18" />
              <line x1="3" y1="6" x2="3.01" y2="6" />
              <line x1="3" y1="12" x2="3.01" y2="12" />
              <line x1="3" y1="18" x2="3.01" y2="18" />
            </svg>
            Worklist
          </h2>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => window.print()}>
              Export PDF
            </button>
          </div>
        </div>

        {error && <p className="error">{error}</p>}

        <div className="qs-toolbar">
          <div className="qs-toolbar-left">
            <input
              type="search"
              className="qs-input"
              value={quickText}
              onChange={(e) => { setQuickText(e.target.value); setPage(1); }}
              placeholder="Search..."
              aria-label="Search worklist"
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
                    <td colSpan={Math.max(1, activeCols.length)} className="qs-empty">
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
                  paged.map((c) => {
                    const st = c.worklistStatus ?? c.status;
                    const pillClass = st === 'Ready' || st === 'READY' || st === 'Printed'
                      ? 'pill-ok'
                      : st === 'Verification'
                        ? 'pill-info'
                        : 'pill-warn';
                    return (
                      <tr key={c.id}>
                        {visibleCols.caseMrn && (
                          <td>
                            <strong>{c.case_id}</strong>
                            <div className="muted small">MRN {c.mrn}</div>
                          </td>
                        )}
                        {visibleCols.name && <td><strong>{c.full_name}</strong></td>}
                        {visibleCols.phone && <td>{c.phone ?? '—'}</td>}
                        {visibleCols.testName && (
                          <td style={{ whiteSpace: 'normal', minWidth: 180 }}>
                            {c.tests.map((t) => t.test_name).join(', ')}
                          </td>
                        )}
                        {visibleCols.bookingDate && <td>{fmtDateTime(c.created_at)}</td>}
                        {visibleCols.collectionPoint && <td>{c.collection_point ?? '—'}</td>}
                        {visibleCols.panel && <td>{c.panel ?? '—'}</td>}
                        {visibleCols.consultant && <td>{c.consultant ?? '—'}</td>}
                        {visibleCols.status && (
                          <td><span className={`status-pill ${pillClass}`}>{st}</span></td>
                        )}
                      </tr>
                    );
                  })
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
          <span className="muted small">Filter samples by collection point.</span>
        </div>

        <div className="wl-filter-group">
          <span className="wl-group-label">STATUS</span>
          <div className="wl-status-pills">
            {STATUS_PILLS.map((sp) => {
              const active = draft.status === sp.value;
              return (
                <button
                  key={sp.value}
                  type="button"
                  className={`wl-status-btn ${sp.tone}${active ? ' is-selected' : ''}`}
                  onClick={() => setDraft((prev) => ({
                    ...prev,
                    status: prev.status === sp.value ? 'ALL' : sp.value,
                  }))}
                >
                  {sp.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="vf-filter-footer">
          <button
            type="button"
            className="btn-outline"
            onClick={() => {
              setDraft(filters);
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
    </div>
  );
}
