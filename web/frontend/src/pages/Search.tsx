// Search Records (/search): full clinical search with top summary strip,
// Summary PDF modal, collapsible CaseFilters, live search input,
// Show/Hide Columns menu, sortable blue-header table, expandable test rows,
// row actions (Slip, Reports, Pay Dues, Refund, Edit), and pagination.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, fmtDateTime, money, filtersToQuery, type CaseRow, type Filters } from '../clinical';
import CaseFilters from '../components/CaseFilters';
import PayDuesModal from '../components/PayDuesModal';
import RefundModal from '../components/RefundModal';
import ReportPreviewModal from '../components/ReportPreviewModal';
import SlipPreviewModal from '../components/SlipPreviewModal';
import SummaryModal from '../components/SummaryModal';

type ColKey =
  | 'caseMrn' | 'nameAge' | 'phone' | 'date' | 'total' | 'discount'
  | 'net' | 'paid' | 'duePaid' | 'dues' | 'consultant' | 'panel'
  | 'collectionPoint' | 'gender' | 'ageRaw' | 'ageType' | 'status'
  | 'recordId' | 'referrer' | 'entryDateRaw' | 'action';

const COLUMN_DEFS: { key: ColKey; label: string; defaultOn: boolean; sortable?: boolean }[] = [
  { key: 'caseMrn', label: 'Case ID/MRN', defaultOn: true, sortable: true },
  { key: 'nameAge', label: 'Name / Age', defaultOn: true, sortable: true },
  { key: 'phone', label: 'Phone', defaultOn: true, sortable: true },
  { key: 'date', label: 'Date', defaultOn: true, sortable: true },
  { key: 'total', label: 'Total', defaultOn: true, sortable: true },
  { key: 'discount', label: 'Disc.', defaultOn: true, sortable: true },
  { key: 'net', label: 'Net', defaultOn: true, sortable: true },
  { key: 'paid', label: 'Paid', defaultOn: true, sortable: true },
  { key: 'duePaid', label: 'Due Paid', defaultOn: true, sortable: true },
  { key: 'dues', label: 'Dues', defaultOn: true, sortable: true },
  { key: 'consultant', label: 'Consultant', defaultOn: false, sortable: true },
  { key: 'panel', label: 'Panel', defaultOn: false, sortable: true },
  { key: 'collectionPoint', label: 'Collection Point', defaultOn: false, sortable: true },
  { key: 'gender', label: 'Gender', defaultOn: false, sortable: true },
  { key: 'ageRaw', label: 'Age (Raw)', defaultOn: false, sortable: true },
  { key: 'ageType', label: 'Age Type', defaultOn: false, sortable: true },
  { key: 'status', label: 'Status', defaultOn: false, sortable: true },
  { key: 'recordId', label: 'Record ID', defaultOn: false, sortable: true },
  { key: 'referrer', label: 'Referrer', defaultOn: false, sortable: true },
  { key: 'entryDateRaw', label: 'Entry Date (Raw)', defaultOn: false, sortable: true },
  { key: 'action', label: 'Action', defaultOn: true, sortable: false },
];

export default function Search() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [quickText, setQuickText] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [payDuesCase, setPayDuesCase] = useState<CaseRow | null>(null);
  const [refundCase, setRefundCase] = useState<CaseRow | null>(null);
  const [slipCaseId, setSlipCaseId] = useState<string | null>(null);
  const [reportCaseId, setReportCaseId] = useState<string | null>(null);
  const [showSummary, setShowSummary] = useState(false);

  const [showCols, setShowCols] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>(() => {
    const init = {} as Record<ColKey, boolean>;
    for (const col of COLUMN_DEFS) init[col.key] = col.defaultOn;
    return init;
  });
  const [sortKey, setSortKey] = useState<ColKey>('date');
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
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/cases?${filtersToQuery(f)}`);
      if (seq !== reqSeq.current) return;
      setCases(d.cases);
      setTotal(d.total);
      setPage(1);
    } catch (err) {
      if (seq !== reqSeq.current) return;
      setError(err instanceof ApiError ? err.message : 'Could not load cases.');
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const quick = searchParams.get('quick');
    if (quick) {
      setQuickText(quick);
      setFilters({ ...EMPTY_FILTERS, quick });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.get('quick')]);

  useEffect(() => {
    const t = setTimeout(() => void load(filters), 250);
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
        case 'nameAge': return c.full_name || '';
        case 'phone': return c.phone || '';
        case 'date': return new Date(c.created_at).getTime() || 0;
        case 'total': return Number(c.total) || 0;
        case 'discount': return Number(c.discount_amount) || 0;
        case 'net': return Number(c.net) || 0;
        case 'paid': return Number(c.paid) || 0;
        case 'duePaid': return Number(c.due_paid) || 0;
        case 'dues': return Number(c.balance) || 0;
        case 'consultant': return c.consultant || '';
        case 'panel': return c.panel || '';
        case 'collectionPoint': return c.collection_point || '';
        case 'gender': return c.gender || '';
        case 'ageRaw': return Number(c.age) || 0;
        case 'ageType': return c.age_unit || '';
        case 'status': return c.status || '';
        case 'recordId': return c.id;
        case 'referrer': return c.ref_by || '';
        case 'entryDateRaw': return c.created_at || '';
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

  const summaryStats = useMemo(() => {
    return cases.reduce(
      (acc, c) => ({
        total: acc.total + (Number(c.total) || 0),
        discount: acc.discount + (Number(c.discount_amount) || 0),
        net: acc.net + (Number(c.net) || 0),
        paid: acc.paid + (Number(c.paid) || 0) + (Number(c.due_paid) || 0),
        dues: acc.dues + (Number(c.balance) || 0),
      }),
      { total: 0, discount: 0, net: 0, paid: 0, dues: 0 },
    );
  }, [cases]);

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
    <div className="sr-page">
      <div className="sr-card">
        <div className="qs-header-row">
          <h2 className="qs-heading" style={{ borderBottom: 'none', paddingBottom: 0, marginBottom: 0 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            Search Records
          </h2>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => setShowSummary(true)}>
              Summary
            </button>
            <button
              type="button"
              className="qs-filter-btn"
              onClick={() => setShowFilters((s) => !s)}
            >
              {showFilters ? 'Hide Filters' : 'Show Filters'}
            </button>
          </div>
        </div>

        {/* Live Summary Strip at top */}
        <div className="sr-summary-strip">
          <div className="sr-stat">
            <span>Records</span>
            <strong>{total}</strong>
          </div>
          <div className="sr-stat">
            <span>Total</span>
            <strong>Rs {money(summaryStats.total)}</strong>
          </div>
          <div className="sr-stat">
            <span>Discount</span>
            <strong>Rs {money(summaryStats.discount)}</strong>
          </div>
          <div className="sr-stat">
            <span>Net</span>
            <strong>Rs {money(summaryStats.net)}</strong>
          </div>
          <div className="sr-stat sr-stat-ok">
            <span>Paid</span>
            <strong>Rs {money(summaryStats.paid)}</strong>
          </div>
          <div className="sr-stat sr-stat-warn">
            <span>Dues</span>
            <strong>Rs {money(summaryStats.dues)}</strong>
          </div>
        </div>

        {showFilters && (
          <CaseFilters
            filters={filters}
            onChange={(next) => {
              setQuickText('');
              setFilters({ ...next, quick: '' });
            }}
            onRefresh={() => void load(filters)}
            showFilters={showFilters}
            onToggleFilters={() => setShowFilters((s) => !s)}
          />
        )}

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
              aria-label="Search records"
            />
            <span className="qs-count">
              {loading ? 'Searching…' : `${from}-${to} of ${total}`}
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
                        {visibleCols.nameAge && (
                          <td>
                            <strong>{c.full_name}</strong>
                            <div className="muted small">{c.age ? `${c.age}${c.age_unit || 'Y'}` : '—'} {c.gender || ''}</div>
                          </td>
                        )}
                        {visibleCols.phone && <td>{c.phone || '—'}</td>}
                        {visibleCols.date && <td>{fmtDateTime(c.created_at)}</td>}
                        {visibleCols.total && <td>{money(c.total)}</td>}
                        {visibleCols.discount && <td>{money(c.discount_amount)}</td>}
                        {visibleCols.net && <td>{money(c.net)}</td>}
                        {visibleCols.paid && <td>{money(c.paid)}</td>}
                        {visibleCols.duePaid && <td>{money(c.due_paid)}</td>}
                        {visibleCols.dues && <td>{money(c.balance)}</td>}
                        {visibleCols.consultant && <td>{c.consultant || '—'}</td>}
                        {visibleCols.panel && <td>{c.panel || '—'}</td>}
                        {visibleCols.collectionPoint && <td>{c.collection_point || '—'}</td>}
                        {visibleCols.gender && <td>{c.gender || '—'}</td>}
                        {visibleCols.ageRaw && <td>{c.age ?? '—'}</td>}
                        {visibleCols.ageType && <td>{c.age_unit || '—'}</td>}
                        {visibleCols.status && <td>{c.status}</td>}
                        {visibleCols.recordId && <td>{c.id}</td>}
                        {visibleCols.referrer && <td>{c.ref_by || '—'}</td>}
                        {visibleCols.entryDateRaw && <td>{c.created_at}</td>}
                        {visibleCols.action && (
                          <td>
                            <span className="action-buttons">
                              <button type="button" className="btn-outline" onClick={() => setSlipCaseId(c.case_id)}>Slip</button>
                              <button type="button" className="btn-outline" onClick={() => setReportCaseId(c.case_id)}>Reports</button>
                              <button type="button" className="btn-outline" disabled={Number(c.balance) <= 0} title={Number(c.balance) <= 0 ? 'No outstanding balance' : 'Pay Dues'} onClick={() => setPayDuesCase(c)}>Pay Dues</button>
                              <button type="button" className="btn-outline" disabled={Number(c.paid) + Number(c.due_paid) <= 0} title={Number(c.paid) + Number(c.due_paid) <= 0 ? 'Nothing paid to refund' : 'Refund'} onClick={() => setRefundCase(c)}>Refund</button>
                              <button type="button" className="btn-outline" onClick={() => navigate(`/reception/patient-booking?caseId=${encodeURIComponent(c.case_id)}`)}>Edit</button>
                            </span>
                          </td>
                        )}
                      </tr>
                      {expanded.has(c.case_id) && (
                        <tr key={`${c.id}-tests`} className="expanded-row">
                          <td colSpan={activeCols.length + 1}>
                            <table className="table" style={{ marginTop: 0 }}>
                              <thead><tr><th>Test</th><th>Charges</th><th>Collected</th><th>Urgent</th><th>Status</th></tr></thead>
                              <tbody>
                                {c.tests.map((t) => (
                                  <tr key={t.id}>
                                    <td>{t.test_name}</td>
                                    <td>{money(t.charges)}</td>
                                    <td>{t.is_collected ? 'Yes' : 'No'}</td>
                                    <td>{t.is_urgent ? 'Yes' : 'No'}</td>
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

      {payDuesCase && (
        <PayDuesModal
          caseRow={payDuesCase}
          onClose={() => setPayDuesCase(null)}
          onPaid={(message) => { setToast(message); void load(filters); }}
        />
      )}
      {refundCase && (
        <RefundModal
          caseRow={refundCase}
          onClose={() => setRefundCase(null)}
          onRefunded={(message) => { setToast(message); void load(filters); }}
        />
      )}
      {slipCaseId && <SlipPreviewModal caseId={slipCaseId} onClose={() => setSlipCaseId(null)} />}
      {reportCaseId && <ReportPreviewModal caseId={reportCaseId} onClose={() => setReportCaseId(null)} />}
      {showSummary && <SummaryModal onClose={() => setShowSummary(false)} />}
    </div>
  );
}
