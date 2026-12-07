// Reports (/reports, §3.28): filters date range, Collection Point,
// Consultants, Panel, MR#, Case ID, Patient Name, Phone, Dues Only.
// Lists cases with their reports (Report Preview + Save PDF + Print +
// WhatsApp actions, same agent behaviour as the slip/report previews).
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, downloadFile } from '../api';
import { fmtDateTime, money, type CaseRow } from '../clinical';
import { useLookups } from '../components/CaseFilters';
import ReportPreviewModal from '../components/ReportPreviewModal';
import { WhatsAppBox, printCase } from '../components/AgentActions';

interface Filters {
  dateFrom: string;
  dateTo: string;
  collectionPointId: string;
  panelId: string;
  consultantId: string;
  mrn: string;
  caseId: string;
  name: string;
  phone: string;
  duesOnly: boolean;
}

const EMPTY: Filters = {
  dateFrom: '',
  dateTo: '',
  collectionPointId: '',
  panelId: '',
  consultantId: '',
  mrn: '',
  caseId: '',
  name: '',
  phone: '',
  duesOnly: false,
};

type SortKey = 'case_id' | 'created_at' | 'full_name' | 'mrn' | 'collection_point' | 'panel' | 'consultant' | 'total' | 'paid' | 'balance' | 'status';
type ColKey = SortKey | 'actions';

const COLUMN_DEFS: { key: ColKey; label: string; defaultVisible: boolean }[] = [
  { key: 'case_id', label: 'Case ID', defaultVisible: true },
  { key: 'created_at', label: 'Date & Time', defaultVisible: true },
  { key: 'full_name', label: 'Patient', defaultVisible: true },
  { key: 'mrn', label: 'MR#', defaultVisible: true },
  { key: 'collection_point', label: 'Collection Point', defaultVisible: false },
  { key: 'panel', label: 'Panel', defaultVisible: false },
  { key: 'consultant', label: 'Consultant', defaultVisible: true },
  { key: 'total', label: 'Total', defaultVisible: true },
  { key: 'paid', label: 'Paid', defaultVisible: true },
  { key: 'balance', label: 'Due', defaultVisible: true },
  { key: 'status', label: 'Status', defaultVisible: true },
  { key: 'actions', label: 'Actions', defaultVisible: true },
];

export default function Reports() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [showFilters, setShowFilters] = useState(false);

  const [cases, setCases] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reportCaseId, setReportCaseId] = useState<string | null>(null);
  const [whatsappCaseId, setWhatsappCaseId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [searchQ, setSearchQ] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [showColsMenu, setShowColsMenu] = useState(false);
  const colsMenuRef = useRef<HTMLDivElement | null>(null);
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>(() => {
    const init = {} as Record<ColKey, boolean>;
    for (const c of COLUMN_DEFS) init[c.key] = c.defaultVisible;
    return init;
  });

  const { lookups } = useLookups();

  const load = useCallback(async (f: Filters) => {
    setLoading(true);
    setError('');
    try {
      const q = new URLSearchParams();
      if (f.dateFrom) q.set('dateFrom', f.dateFrom);
      if (f.dateTo) q.set('dateTo', f.dateTo);
      if (f.collectionPointId) q.set('collectionPointId', f.collectionPointId);
      if (f.panelId) q.set('panelId', f.panelId);
      if (f.consultantId) q.set('consultantId', f.consultantId);
      if (f.mrn) q.set('mrn', f.mrn);
      if (f.caseId) q.set('caseId', f.caseId);
      if (f.name) q.set('name', f.name);
      if (f.phone) q.set('phone', f.phone);
      if (f.duesOnly) q.set('duesOnly', '1');
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/reports?${q.toString()}`);
      setCases(d.cases);
      setTotal(d.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filters);
  }, [filters, load]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (colsMenuRef.current && !colsMenuRef.current.contains(e.target as Node)) {
        setShowColsMenu(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  function showResult(message: string, isError: boolean) {
    setNotice(message);
    setNoticeError(isError);
  }

  async function savePdf(c: CaseRow) {
    setBusy(true);
    setNotice('');
    try {
      await downloadFile(`/cases/${encodeURIComponent(c.case_id)}/report.pdf`, `report-${c.case_id}.pdf`);
      showResult('Report PDF downloaded.', false);
    } catch (err) {
      showResult(err instanceof ApiError ? err.message : 'Download failed.', true);
    } finally {
      setBusy(false);
    }
  }

  async function print(c: CaseRow) {
    setBusy(true);
    setNotice('');
    try {
      showResult(await printCase(c.case_id, 'report'), false);
    } catch (err) {
      showResult(err instanceof ApiError ? err.message : 'Printing failed.', true);
    } finally {
      setBusy(false);
    }
  }

  const filteredAndSorted = useMemo(() => {
    const term = searchQ.trim().toLowerCase();
    const list = term
      ? cases.filter((c) => {
          return (
            c.case_id.toLowerCase().includes(term) ||
            c.full_name.toLowerCase().includes(term) ||
            c.mrn.toLowerCase().includes(term) ||
            (c.consultant || '').toLowerCase().includes(term) ||
            (c.collection_point || '').toLowerCase().includes(term) ||
            (c.panel || '').toLowerCase().includes(term) ||
            (c.phone || '').toLowerCase().includes(term)
          );
        })
      : [...cases];

    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'case_id':
          cmp = a.case_id.localeCompare(b.case_id);
          break;
        case 'created_at':
          cmp = String(a.created_at).localeCompare(String(b.created_at));
          break;
        case 'full_name':
          cmp = a.full_name.localeCompare(b.full_name);
          break;
        case 'mrn':
          cmp = a.mrn.localeCompare(b.mrn);
          break;
        case 'collection_point':
          cmp = (a.collection_point || '').localeCompare(b.collection_point || '');
          break;
        case 'panel':
          cmp = (a.panel || '').localeCompare(b.panel || '');
          break;
        case 'consultant':
          cmp = (a.consultant || '').localeCompare(b.consultant || '');
          break;
        case 'total':
          cmp = Number(a.total) - Number(b.total);
          break;
        case 'paid':
          cmp = (Number(a.paid) + Number(a.due_paid)) - (Number(b.paid) + Number(b.due_paid));
          break;
        case 'balance':
          cmp = Number(a.balance) - Number(b.balance);
          break;
        case 'status':
          cmp = a.status.localeCompare(b.status);
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [cases, searchQ, sortKey, sortDir]);

  const kpiStats = useMemo(() => {
    let sumNet = 0;
    let sumPaid = 0;
    let sumDue = 0;
    for (const c of filteredAndSorted) {
      sumNet += Number(c.net ?? c.total ?? 0);
      sumPaid += Number(c.paid || 0) + Number(c.due_paid || 0);
      sumDue += Number(c.balance || 0);
    }
    return {
      count: filteredAndSorted.length,
      sumTotal: sumNet,
      sumPaid,
      sumDue,
    };
  }, [filteredAndSorted]);

  const totalCount = filteredAndSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageItems = filteredAndSorted.slice(pageStart, pageStart + pageSize);
  const fromCount = totalCount === 0 ? 0 : pageStart + 1;
  const toCount = Math.min(totalCount, pageStart + pageItems.length);

  useEffect(() => {
    setPage(1);
  }, [searchQ, pageSize]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  function toggleCol(key: ColKey) {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function applyFilters() {
    setPage(1);
    setFilters(draft);
  }

  function resetFilters() {
    setDraft(EMPTY);
    setFilters(EMPTY);
    setSearchQ('');
    setPage(1);
  }

  const setDraftField = (patch: Partial<Filters>) => setDraft((d) => ({ ...d, ...patch }));
  const visibleColCount = COLUMN_DEFS.reduce((acc, c) => acc + (visibleCols[c.key] ? 1 : 0), 0);

  return (
    <div className={showFilters ? 'vf-layout' : 'sr-page'}>
      <div className="sr-card" style={{ minWidth: 0 }}>
        <div className="qs-header-row">
          <div>
            <h2 className="qs-heading">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
              Reports
            </h2>
            <p className="inv-subtitle">
              Cases with saved results or recorded payments ({total} total).
            </p>
          </div>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => void load(filters)}>
              ↻ Refresh
            </button>
            <button
              type="button"
              className="qs-filter-btn"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
              </svg>
              {showFilters ? 'Hide Filters' : 'Show Filters'}
            </button>
          </div>
        </div>

        {/* Summary KPI Cards */}
        <div className="exp-summary-grid">
          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#eef2ff', color: '#4f46e5' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Total Reports</div>
              <div className="exp-kpi-val">{kpiStats.count}</div>
            </div>
          </div>

          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#eff6ff', color: '#0284c7' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <rect x="2" y="6" width="20" height="12" rx="2" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Total Billed</div>
              <div className="exp-kpi-val">{money(kpiStats.sumTotal)}</div>
            </div>
          </div>

          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Total Collected</div>
              <div className="exp-kpi-val">{money(kpiStats.sumPaid)}</div>
            </div>
          </div>

          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#fffbeb', color: '#d97706' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Pending Dues</div>
              <div className="exp-kpi-val">{money(kpiStats.sumDue)}</div>
            </div>
          </div>
        </div>

        {notice && (
          <p className={noticeError ? 'error' : 'toast ok'} role="status">
            {notice}
          </p>
        )}
        {error && <p className="error">{error}</p>}

        <div className="qs-toolbar">
          <div className="qs-toolbar-left">
            <input
              className="qs-input"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search case, patient, MR#..."
              aria-label="Search reports"
            />
            <span className="qs-count">
              {fromCount}-{toCount} of {totalCount}
            </span>
          </div>

          <div className="qs-cols-wrap" ref={colsMenuRef}>
            <button
              type="button"
              className="btn-outline"
              onClick={() => setShowColsMenu((v) => !v)}
              aria-expanded={showColsMenu}
            >
              Columns ⌄
            </button>
            {showColsMenu && (
              <div className="qs-cols-menu sr-cols-menu">
                <div className="qs-cols-title">SHOW/HIDE COLUMNS</div>
                <div className="qs-cols-list">
                  {COLUMN_DEFS.map((c) => (
                    <label key={c.key} className="qs-col-item">
                      <input
                        type="checkbox"
                        checked={visibleCols[c.key]}
                        onChange={() => toggleCol(c.key)}
                      />
                      <span>{c.label}</span>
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
                  {visibleCols.case_id && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('case_id')}>
                        <span>CASE ID</span>
                        <span className="qs-sort-arrows">{sortKey === 'case_id' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.created_at && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('created_at')}>
                        <span>DATE &amp; TIME</span>
                        <span className="qs-sort-arrows">{sortKey === 'created_at' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.full_name && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('full_name')}>
                        <span>PATIENT</span>
                        <span className="qs-sort-arrows">{sortKey === 'full_name' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.mrn && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('mrn')}>
                        <span>MR#</span>
                        <span className="qs-sort-arrows">{sortKey === 'mrn' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.collection_point && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('collection_point')}>
                        <span>COLLECTION POINT</span>
                        <span className="qs-sort-arrows">{sortKey === 'collection_point' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.panel && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('panel')}>
                        <span>PANEL</span>
                        <span className="qs-sort-arrows">{sortKey === 'panel' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.consultant && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('consultant')}>
                        <span>CONSULTANT</span>
                        <span className="qs-sort-arrows">{sortKey === 'consultant' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.total && (
                    <th style={{ textAlign: 'right' }}>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('total')}>
                        <span>TOTAL</span>
                        <span className="qs-sort-arrows">{sortKey === 'total' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.paid && (
                    <th style={{ textAlign: 'right' }}>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('paid')}>
                        <span>PAID</span>
                        <span className="qs-sort-arrows">{sortKey === 'paid' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.balance && (
                    <th style={{ textAlign: 'right' }}>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('balance')}>
                        <span>DUE</span>
                        <span className="qs-sort-arrows">{sortKey === 'balance' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.status && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('status')}>
                        <span>STATUS</span>
                        <span className="qs-sort-arrows">{sortKey === 'status' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.actions && <th style={{ textAlign: 'center' }}>ACTIONS</th>}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={visibleColCount} className="qs-empty">
                      <div className="qs-empty-inner">Loading reports…</div>
                    </td>
                  </tr>
                ) : pageItems.length === 0 ? (
                  <tr>
                    <td colSpan={visibleColCount} className="qs-empty">
                      <div className="qs-empty-inner">No records found</div>
                    </td>
                  </tr>
                ) : (
                  pageItems.map((c) => (
                    <Fragment key={c.id}>
                      <tr>
                        {visibleCols.case_id && (
                          <td>
                            <strong>{c.case_id}</strong>
                          </td>
                        )}
                        {visibleCols.created_at && <td>{fmtDateTime(c.created_at)}</td>}
                        {visibleCols.full_name && <td>{c.full_name}</td>}
                        {visibleCols.mrn && <td>{c.mrn}</td>}
                        {visibleCols.collection_point && <td>{c.collection_point ?? '—'}</td>}
                        {visibleCols.panel && <td>{c.panel ?? '—'}</td>}
                        {visibleCols.consultant && <td>{c.consultant ?? '—'}</td>}
                        {visibleCols.total && <td style={{ textAlign: 'right' }}>{money(c.total)}</td>}
                        {visibleCols.paid && (
                          <td style={{ textAlign: 'right' }}>{money(Number(c.paid) + Number(c.due_paid))}</td>
                        )}
                        {visibleCols.balance && (
                          <td style={{ textAlign: 'right', fontWeight: 700, color: Number(c.balance) > 0 ? '#dc2626' : undefined }}>
                            {money(c.balance)}
                          </td>
                        )}
                        {visibleCols.status && (
                          <td>
                            <span className={`status-pill ${c.status === 'READY' || c.status === 'PRINTED' ? 'pill-ok' : 'pill-warn'}`}>
                              {c.status}
                            </span>
                          </td>
                        )}
                        {visibleCols.actions && (
                          <td style={{ textAlign: 'center' }}>
                            <span className="action-buttons">
                              <button type="button" className="btn-outline" onClick={() => setReportCaseId(c.case_id)}>
                                Preview
                              </button>
                              <button type="button" className="btn-outline" disabled={busy} onClick={() => void savePdf(c)}>
                                PDF
                              </button>
                              <button type="button" className="btn-outline" disabled={busy} onClick={() => void print(c)}>
                                Print
                              </button>
                              <button
                                type="button"
                                className="btn-outline"
                                onClick={() => setWhatsappCaseId(whatsappCaseId === c.case_id ? null : c.case_id)}
                              >
                                WhatsApp
                              </button>
                            </span>
                          </td>
                        )}
                      </tr>
                      {whatsappCaseId === c.case_id && (
                        <tr className="expanded-row">
                          <td colSpan={visibleColCount}>
                            <WhatsAppBox
                              caseId={c.case_id}
                              kind="report"
                              phone={c.whatsapp_no || c.phone || ''}
                              onResult={showResult}
                            />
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
                {totalCount === 0 ? '1 / 0' : `${safePage} / ${totalPages}`}
              </span>
              <button
                type="button"
                className="btn-outline"
                disabled={safePage >= totalPages || totalCount === 0}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next ›
              </button>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label="Records per page"
              >
                <option value={10}>10 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Toggleable Right Filters Sidebar */}
      {showFilters && (
        <aside className="vf-filters-card">
          <div className="vf-filters-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <span
                aria-hidden="true"
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6,
                  background: '#4f46e5',
                  color: '#fff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                </svg>
              </span>
              FILTERS
            </span>
            <button type="button" className="vf-reset-btn" onClick={resetFilters} title="Reset filters" aria-label="Reset filters">
              ↺
            </button>
          </div>

          <div className="wl-filter-group">
            <span className="wl-group-label">DATE RANGE</span>
            <label className="field">
              <span>From</span>
              <input type="date" value={draft.dateFrom} onChange={(e) => setDraftField({ dateFrom: e.target.value })} />
            </label>
            <label className="field">
              <span>To</span>
              <input type="date" value={draft.dateTo} onChange={(e) => setDraftField({ dateTo: e.target.value })} />
            </label>
          </div>

          <div className="wl-filter-group">
            <label className="field">
              <span>Collection Point</span>
              <select
                value={draft.collectionPointId}
                onChange={(e) => setDraftField({ collectionPointId: e.target.value })}
              >
                <option value="">All</option>
                {lookups?.collectionPoints.map((cp) => (
                  <option key={cp.id} value={cp.id}>{cp.name}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Consultants</span>
              <select
                value={draft.consultantId}
                onChange={(e) => setDraftField({ consultantId: e.target.value })}
              >
                <option value="">All</option>
                {lookups?.consultants.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Panel</span>
              <select value={draft.panelId} onChange={(e) => setDraftField({ panelId: e.target.value })}>
                <option value="">All</option>
                {lookups?.panels.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>MR#</span>
              <input value={draft.mrn} onChange={(e) => setDraftField({ mrn: e.target.value })} placeholder="MR#" />
            </label>

            <label className="field">
              <span>Case ID</span>
              <input value={draft.caseId} onChange={(e) => setDraftField({ caseId: e.target.value })} placeholder="Case ID" />
            </label>

            <label className="field">
              <span>Patient Name</span>
              <input value={draft.name} onChange={(e) => setDraftField({ name: e.target.value })} placeholder="Patient Name" />
            </label>

            <label className="field">
              <span>Phone</span>
              <input value={draft.phone} onChange={(e) => setDraftField({ phone: e.target.value })} placeholder="0300-0000000" />
            </label>

            <label className="checkbox-row" style={{ marginTop: '0.25rem' }}>
              <input
                type="checkbox"
                checked={draft.duesOnly}
                onChange={(e) => setDraftField({ duesOnly: e.target.checked })}
              />
              Dues Only
            </label>
          </div>

          <div className="vf-filter-footer">
            <button type="button" className="btn-outline" onClick={resetFilters}>
              CLEAR
            </button>
            <button type="button" className="qs-filter-btn" onClick={applyFilters}>
              🔍 APPLY
            </button>
          </div>
        </aside>
      )}

      {reportCaseId && <ReportPreviewModal caseId={reportCaseId} onClose={() => setReportCaseId(null)} />}
    </div>
  );
}
