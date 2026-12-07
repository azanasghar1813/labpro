// Worklist (/worklist): 2-column layout matching the reference UI —
// Export PDF / Print, live search, Show/Hide Columns menu, sortable blue-header
// table, pagination, and right-hand FILTERS sidebar (Date Range, Collection Point,
// color-coded Status pills: Pending / Verification / Ready / Printed, Cancel / Apply).
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, flagLabel, fmtDateTime, filtersToQuery, type CaseRow, type CaseTestRow, type Filters } from '../clinical';
import { useLookups } from '../components/CaseFilters';
import ResultEntryModal from '../components/ResultEntryModal';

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

  const [showFilters, setShowFilters] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [openMenu, setOpenMenu] = useState<{
    key: string;
    top: number;
    left: number;
    caseRow: CaseRow;
    test: CaseTestRow;
    isCaseRow: boolean;
  } | null>(null);
  const [resultTestId, setResultTestId] = useState<number | null>(null);
  const [auditTarget, setAuditTarget] = useState<{ caseRow: CaseRow; test: CaseTestRow } | null>(null);
  const [auditHistory, setAuditHistory] = useState<{ id: number; parameter: string | null; result_value: string | null; flag: string; created_at: string; entered_by: string | null }[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const reqSeq = useRef(0);
  const colsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (colsRef.current && !colsRef.current.contains(e.target as Node)) {
        setShowCols(false);
      }
      const el = e.target as HTMLElement | null;
      if (!el?.closest('.wl-action-cell') && !el?.closest('.wl-action-menu')) {
        setOpenMenu(null);
      }
    };
    const onScrollOrResize = () => setOpenMenu(null);
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, []);

  function toggleActionMenu(
    e: React.MouseEvent<HTMLButtonElement>,
    key: string,
    caseRow: CaseRow,
    test: CaseTestRow,
    isCaseRow: boolean,
  ) {
    if (openMenu?.key === key) {
      setOpenMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuW = 180;
    const menuH = 92;
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const openUp = spaceBelow < menuH && rect.top > menuH;
    const top = openUp ? Math.max(10, rect.top - menuH - 4) : Math.min(window.innerHeight - menuH - 10, rect.bottom + 4);
    const left = Math.max(10, Math.min(rect.right - menuW, window.innerWidth - menuW - 10));
    setOpenMenu({ key, top, left, caseRow, test, isCaseRow });
  }

  function toggleExpand(caseId: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(caseId)) next.delete(caseId);
      else next.add(caseId);
      return next;
    });
  }

  function openAudit(caseRow: CaseRow, test: CaseTestRow) {
    setOpenMenu(null);
    setAuditTarget({ caseRow, test });
    setAuditHistory([]);
    setAuditLoading(true);
    api
      .get<{ history: { id: number; parameter: string | null; result_value: string | null; flag: string; created_at: string; entered_by: string | null }[] }>(`/case-tests/${test.id}/history`)
      .then((d) => setAuditHistory(d.history || []))
      .catch(() => setAuditHistory([]))
      .finally(() => setAuditLoading(false));
  }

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
    <div className={`vf-layout ${showFilters ? '' : 'is-no-filters'}`}>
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
          <div className="qs-header-actions" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn-outline" onClick={() => window.print()}>
              Export PDF
            </button>
            <button type="button" className="qs-filter-btn" onClick={() => setShowFilters((s) => !s)}>
              {showFilters ? 'Hide Filters' : 'Show Filters'}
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
                  <th style={{ width: 38 }} aria-label="Expand" />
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
                  <th style={{ textAlign: 'center', width: 70 }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(1, activeCols.length + 2)} className="qs-empty">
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
                    const isOpen = expanded.has(c.id);
                    const caseMenuKey = `case-${c.id}`;
                    const primaryTest = c.tests.find((t) => t.status === 'PENDING') ?? c.tests[0];
                    return (
                      <Fragment key={c.id}>
                        <tr>
                          <td>
                            <button
                              type="button"
                              className="wl-expand-btn"
                              onClick={() => toggleExpand(c.id)}
                              aria-expanded={isOpen}
                              aria-label={isOpen ? 'Collapse tests' : 'Expand tests'}
                              title={isOpen ? 'Hide tests' : 'Show test details'}
                            >
                              {isOpen ? '▾' : '▸'}
                            </button>
                          </td>
                          {visibleCols.caseMrn && (
                            <td>
                              <strong>{c.case_id}</strong>
                              <div className="muted small">MRN {c.mrn}</div>
                            </td>
                          )}
                          {visibleCols.name && (
                            <td>
                              <button type="button" className="wl-patient-link" onClick={() => toggleExpand(c.id)}>
                                <strong>{c.full_name}</strong>
                              </button>
                            </td>
                          )}
                          {visibleCols.phone && <td>{c.phone ?? '—'}</td>}
                          {visibleCols.testName && (
                            <td style={{ whiteSpace: 'normal', minWidth: 180 }}>
                              <button type="button" className="wl-tests-summary" onClick={() => toggleExpand(c.id)}>
                                <span className="bk-code-pill">{c.tests.length} {c.tests.length === 1 ? 'Test' : 'Tests'}</span>
                                <span>{c.tests.map((t) => t.test_name).join(', ')}</span>
                              </button>
                            </td>
                          )}
                          {visibleCols.bookingDate && <td>{fmtDateTime(c.created_at)}</td>}
                          {visibleCols.collectionPoint && <td>{c.collection_point ?? '—'}</td>}
                          {visibleCols.panel && <td>{c.panel ?? '—'}</td>}
                          {visibleCols.consultant && <td>{c.consultant ?? '—'}</td>}
                          {visibleCols.status && (
                            <td><span className={`status-pill ${pillClass}`}>{st}</span></td>
                          )}
                          <td className="wl-action-cell" style={{ textAlign: 'center' }}>
                            {primaryTest && (
                              <button
                                type="button"
                                className="wl-dots-btn"
                                onClick={(e) => toggleActionMenu(e, caseMenuKey, c, primaryTest, true)}
                                aria-label="Actions"
                              >
                                ⋮
                              </button>
                            )}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="expanded-row">
                            <td colSpan={activeCols.length + 2} style={{ padding: '8px 14px 12px 44px' }}>
                              <table className="table wl-subtable" style={{ marginTop: 0 }}>
                                <thead>
                                  <tr>
                                    <th>Test Name</th>
                                    <th>Collected</th>
                                    <th>Urgent</th>
                                    <th>Status</th>
                                    <th style={{ textAlign: 'center', width: 90 }}>Action</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {c.tests.map((t) => {
                                    const tMenuKey = `test-${t.id}`;
                                    const tPill = t.status === 'READY' || t.status === 'VERIFIED' || t.status === 'PRINTED'
                                      ? 'pill-ok'
                                      : 'pill-warn';
                                    return (
                                      <tr key={t.id}>
                                        <td><strong>{t.test_name}</strong></td>
                                        <td>{t.is_collected ? 'Yes' : 'No'}</td>
                                        <td>{t.is_urgent ? 'Yes' : 'No'}</td>
                                        <td><span className={`status-pill ${tPill}`}>{t.status}</span></td>
                                        <td className="wl-action-cell" style={{ textAlign: 'center' }}>
                                          <button
                                            type="button"
                                            className="wl-dots-btn"
                                            onClick={(e) => toggleActionMenu(e, tMenuKey, c, t, false)}
                                            aria-label={`Actions for ${t.test_name}`}
                                          >
                                            ⋮
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </Fragment>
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

      {showFilters && (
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
      )}

      {openMenu && createPortal(
        <div
          className="wl-action-menu wl-action-menu-portal"
          style={{ top: openMenu.top, left: openMenu.left }}
        >
          <button
            type="button"
            onClick={() => {
              const m = openMenu;
              setOpenMenu(null);
              if (m.isCaseRow && m.caseRow.tests.length > 1) toggleExpand(m.caseRow.id);
              else setResultTestId(m.test.id);
            }}
          >
            <span>⊕</span> {openMenu.isCaseRow && openMenu.caseRow.tests.length > 1 ? 'View / Add Results' : 'Add Result'}
          </button>
          <button
            type="button"
            onClick={() => openAudit(openMenu.caseRow, openMenu.test)}
          >
            <span>🛡</span> Audit
          </button>
        </div>,
        document.body,
      )}

      {resultTestId !== null && (
        <ResultEntryModal
          caseTestId={resultTestId}
          lookups={lookups}
          onClose={() => setResultTestId(null)}
          onSaved={() => {
            setResultTestId(null);
            void load(filters);
          }}
        />
      )}

      {auditTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Laboratory Sample Tracking"
          onClick={(e) => { if (e.target === e.currentTarget) setAuditTarget(null); }}
        >
          <div className="modal audit-track-modal">
            <div className="audit-track-head">
              <div className="audit-track-top">
                <div>
                  <div className="audit-track-kicker">LABORATORY SAMPLE TRACKING</div>
                  <h2 className="audit-track-title">
                    {auditTarget.test.test_name} • {auditTarget.caseRow.case_id}
                  </h2>
                </div>
                <div className="audit-track-head-right">
                  <span className="audit-track-status-pill">
                    <span className="psaved-live-dot" aria-hidden="true" />
                    {auditTarget.test.status === 'PENDING' ? 'TEST CREATED' : auditTarget.test.status}
                  </span>
                  <button type="button" className="audit-track-close" onClick={() => setAuditTarget(null)} aria-label="Close">✕</button>
                </div>
              </div>
              <div className="audit-track-meta">
                <div>
                  <span>PATIENT</span>
                  <strong>{auditTarget.caseRow.full_name}</strong>
                </div>
                <div>
                  <span>TEST</span>
                  <strong>{auditTarget.test.test_name}</strong>
                </div>
              </div>
            </div>

            <div className="audit-track-body">
              <div className="audit-timeline-item">
                <div className="audit-timeline-icon">⊕</div>
                <div className="audit-timeline-card">
                  <div className="audit-card-head">
                    <strong>Test Created</strong>
                    <span className="audit-lab-badge">● LAB</span>
                  </div>
                  <div className="audit-card-meta">
                    <div>
                      <span>TEST CREATED AT</span>
                      <strong>{fmtDateTime(auditTarget.caseRow.created_at)}</strong>
                    </div>
                    <div>
                      <span>COLLECTION POINT</span>
                      <strong>{auditTarget.caseRow.collection_point || 'LAB'}</strong>
                    </div>
                  </div>
                </div>
              </div>

              {auditLoading && <p className="muted small" style={{ paddingLeft: 46 }}>Loading tracking history…</p>}

              {auditHistory.map((h) => (
                <div key={h.id} className="audit-timeline-item">
                  <div className="audit-timeline-icon is-done">✓</div>
                  <div className="audit-timeline-card">
                    <div className="audit-card-head">
                      <strong>Result Saved{h.parameter ? ` — ${h.parameter}` : ''}: {h.result_value ?? '—'}</strong>
                      <span className="audit-lab-badge">{flagLabel(h.flag)}</span>
                    </div>
                    <div className="audit-card-meta">
                      <div>
                        <span>ENTERED AT</span>
                        <strong>{new Date(h.created_at).toLocaleString()}</strong>
                      </div>
                      <div>
                        <span>ENTERED BY</span>
                        <strong>{h.entered_by || 'Operator'}</strong>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
