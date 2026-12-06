// Account Reports (§3.17): all 8 tabs with real data from the database —
// Department, Workload, Expense, Outsource, C-Points, Panels, Share,
// Account. The Account tab keeps the original's gate: it shows nothing
// until a collection point is selected, and then only that point's data.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { PageMessages } from './admin-common';

interface DeptRow { department: string; records: number; tests: number }
interface WorkloadRow { testId: number; testName: string; testCount: number; charges: number; discount: number; net: number; paid: number; due: number; refund: number }
interface ExpenseRow { id: number; vendor: string; purpose: string; invoiceNo: string | null; amount: number; date: string; recordedBy: string | null }
interface OutsourceRow { id: number; testName: string; labName: string; patientName: string; status: string; date: string; caseId: string }
interface CountRow { id: number; name: string; patients: number }
interface ShareRow { consultantId: number; consultantName: string; tests: number; share: number }
interface AccountDay { date: string; patients: number; totalBill: number; discount: number; netBill: number; paid: number; dueReceived: number; dues: number; expenses: number; cash: number }
interface AccountData {
  gated: boolean;
  message?: string;
  collectionPoint?: { id: number; name: string };
  days?: AccountDay[];
  totals?: {
    days: number; patients: number; totalBill: number; discount: number;
    netBill: number; paid: number; dueReceived: number; dues: number; expenses: number; cash: number;
  };
}
interface ReportData {
  from: string;
  to: string;
  department: DeptRow[];
  workload: WorkloadRow[];
  expense: { total: number; records: ExpenseRow[] };
  outsource: OutsourceRow[];
  collectionPoints: CountRow[];
  panels: CountRow[];
  share: ShareRow[];
  account: AccountData;
}
interface CollectionPoint { id: number; name: string }
interface Panel { id: number; name: string }

type Tab = 'department' | 'workload' | 'expense' | 'outsource' | 'cpoints' | 'panels' | 'share' | 'account';
const TABS: { key: Tab; label: string }[] = [
  { key: 'department', label: 'Department Report' },
  { key: 'workload', label: 'Workload Report' },
  { key: 'expense', label: 'Expense Report' },
  { key: 'outsource', label: 'Outsource Report' },
  { key: 'cpoints', label: 'C-Points Report' },
  { key: 'panels', label: 'Panels Report' },
  { key: 'share', label: 'Share Report' },
  { key: 'account', label: 'Account Report' },
];

function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const rs = (n: number) =>
  `Rs ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export default function AccountReports() {
  const [tab, setTab] = useState<Tab>('department');
  const [data, setData] = useState<ReportData | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [cpId, setCpId] = useState('');
  const [panelId, setPanelId] = useState('');

  const [draftFrom, setDraftFrom] = useState(today());
  const [draftTo, setDraftTo] = useState(today());
  const [draftCpId, setDraftCpId] = useState('');
  const [draftPanelId, setDraftPanelId] = useState('');

  const [cps, setCps] = useState<CollectionPoint[]>([]);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast] = useState('');
  const [error, setError] = useState('');

  const tabsScrollRef = useRef<HTMLDivElement | null>(null);

  async function load(overrides?: { from?: string; to?: string; cpId?: string; panelId?: string }) {
    const effFrom = overrides?.from ?? from;
    const effTo = overrides?.to ?? to;
    const effCp = overrides?.cpId ?? cpId;
    const effPanel = overrides?.panelId ?? panelId;

    setLoading(true);
    setError('');
    try {
      const q = new URLSearchParams({ dateFrom: effFrom, dateTo: effTo });
      if (effCp) q.set('collectionPointId', effCp);
      if (effPanel) q.set('panelId', effPanel);
      const d = await api.get<ReportData>(`/account-reports?${q.toString()}`);
      setData(d);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load account reports.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    api.get<{ collectionPoints: CollectionPoint[] }>('/collection-points').then((d) => setCps(d.collectionPoints)).catch(() => {});
    api.get<{ panels: Panel[] }>('/panels').then((d) => setPanels(d.panels)).catch(() => {});
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyFilters() {
    setFrom(draftFrom);
    setTo(draftTo);
    setCpId(draftCpId);
    setPanelId(draftPanelId);
    void load({ from: draftFrom, to: draftTo, cpId: draftCpId, panelId: draftPanelId });
  }

  function resetFilters() {
    const t = today();
    setDraftFrom(t);
    setDraftTo(t);
    setDraftCpId('');
    setDraftPanelId('');
    setFrom(t);
    setTo(t);
    setCpId('');
    setPanelId('');
    void load({ from: t, to: t, cpId: '', panelId: '' });
  }

  function scrollTabs(dir: -1 | 1) {
    if (tabsScrollRef.current) {
      tabsScrollRef.current.scrollBy({ left: dir * 220, behavior: 'smooth' });
    }
  }

  const activeTabLabel = TABS.find((t) => t.key === tab)?.label || 'Report';

  const summaryCards = useMemo(() => {
    if (!data) return [{ label: 'RECORDS', value: '0' }];
    switch (tab) {
      case 'department': {
        const totalTests = data.department.reduce((a, r) => a + Number(r.tests || 0), 0);
        return [
          { label: 'RECORDS', value: String(data.department.length) },
          { label: 'TOTAL TESTS', value: String(totalTests) },
        ];
      }
      case 'workload': {
        const totalTests = data.workload.reduce((a, r) => a + Number(r.testCount || 0), 0);
        const net = data.workload.reduce((a, r) => a + Number(r.net || 0), 0);
        const paid = data.workload.reduce((a, r) => a + Number(r.paid || 0), 0);
        const due = data.workload.reduce((a, r) => a + Number(r.due || 0), 0);
        return [
          { label: 'RECORDS', value: String(data.workload.length) },
          { label: 'TESTS', value: String(totalTests) },
          { label: 'NET CHARGES', value: rs(net) },
          { label: 'PAID / DUE', value: `${rs(paid)} / ${rs(due)}` },
        ];
      }
      case 'expense':
        return [
          { label: 'RECORDS', value: String(data.expense.records.length) },
          { label: 'TOTAL EXPENSES', value: rs(data.expense.total) },
        ];
      case 'outsource':
        return [{ label: 'RECORDS', value: String(data.outsource.length) }];
      case 'cpoints': {
        const pts = data.collectionPoints.reduce((a, r) => a + Number(r.patients || 0), 0);
        return [
          { label: 'RECORDS', value: String(data.collectionPoints.length) },
          { label: 'TOTAL PATIENTS', value: String(pts) },
        ];
      }
      case 'panels': {
        const pts = data.panels.reduce((a, r) => a + Number(r.patients || 0), 0);
        return [
          { label: 'RECORDS', value: String(data.panels.length) },
          { label: 'TOTAL PATIENTS', value: String(pts) },
        ];
      }
      case 'share': {
        const shareSum = data.share.reduce((a, r) => a + Number(r.share || 0), 0);
        return [
          { label: 'RECORDS', value: String(data.share.length) },
          { label: 'TOTAL SHARE', value: rs(shareSum) },
        ];
      }
      case 'account': {
        if (data.account.gated || !data.account.totals) {
          return [{ label: 'RECORDS', value: '0' }];
        }
        const t = data.account.totals;
        return [
          { label: 'DAYS', value: String(t.days) },
          { label: 'PATIENTS', value: String(t.patients) },
          { label: 'NET BILL', value: rs(t.netBill) },
          { label: 'CASH IN HAND', value: rs(t.cash) },
        ];
      }
    }
  }, [data, tab]);

  const isEmpty = useMemo(() => {
    if (!data) return true;
    switch (tab) {
      case 'department': return data.department.length === 0;
      case 'workload': return data.workload.length === 0;
      case 'expense': return data.expense.records.length === 0;
      case 'outsource': return data.outsource.length === 0;
      case 'cpoints': return data.collectionPoints.length === 0;
      case 'panels': return data.panels.length === 0;
      case 'share': return data.share.length === 0;
      case 'account': return data.account.gated || (data.account.days?.length || 0) === 0;
    }
  }, [data, tab]);

  return (
    <div className={showFilters ? 'vf-layout' : 'sr-page'}>
      <div style={{ minWidth: 0 }}>
        {/* Header Row */}
        <div className="qs-header-row" style={{ marginBottom: '0.9rem' }}>
          <h2 className="qs-heading">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
              <polyline points="17 6 23 6 23 12" />
            </svg>
            Account Reports
          </h2>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => window.print()}>
              Print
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

        <PageMessages toast={toast} error={error} />

        {/* Horizontal Scrollable Pill Tabs */}
        <div className="ar-tabs-card">
          <button
            type="button"
            className="ar-scroll-btn"
            onClick={() => scrollTabs(-1)}
            aria-label="Scroll reports left"
          >
            ‹
          </button>
          <div className="ar-tabs-scroll" ref={tabsScrollRef} role="tablist" aria-label="Account report types">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                className={`ar-tab-pill ${tab === t.key ? 'active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ar-scroll-btn"
            onClick={() => scrollTabs(1)}
            aria-label="Scroll reports right"
          >
            ›
          </button>
        </div>

        {/* Stats line & KPI Cards */}
        <p className="ar-stats-heading">
          {activeTabLabel} stats &middot; {from} to {to}
        </p>

        <div className="exp-summary-grid" style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, summaryCards.length))}, minmax(0, 240px))` }}>
          {summaryCards.map((c) => (
            <div key={c.label} className="exp-kpi-card" style={{ background: '#ffffff' }}>
              <div>
                <div className="exp-kpi-label">{c.label}</div>
                <div className="exp-kpi-val">{c.value}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Report Content */}
        {loading ? (
          <div className="ar-empty-box">Loading account reports…</div>
        ) : !data ? (
          <div className="ar-empty-box">Could not load account reports.</div>
        ) : isEmpty ? (
          <div className="ar-empty-box">
            {tab === 'account' && data.account.gated
              ? 'Please select a Collection Point in Filters to view Account Report.'
              : 'No records found for the selected dates.'}
          </div>
        ) : (
          <div className="qs-table-card">
            <div className="qs-table-scroll">
              {tab === 'department' && (
                <table className="qs-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>SR NO</th>
                      <th>DEPARTMENT</th>
                      <th style={{ textAlign: 'right' }}>RECORDS</th>
                      <th style={{ textAlign: 'right' }}>TESTS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.department.map((d, i) => (
                      <tr key={d.department}>
                        <td>{i + 1}</td>
                        <td><strong>{d.department}</strong></td>
                        <td style={{ textAlign: 'right' }}>{d.records}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{d.tests}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'workload' && (
                <table className="qs-table">
                  <thead>
                    <tr>
                      <th>TEST NAME</th>
                      <th style={{ textAlign: 'right' }}>TESTS</th>
                      <th style={{ textAlign: 'right' }}>CHARGES</th>
                      <th style={{ textAlign: 'right' }}>DISCOUNT</th>
                      <th style={{ textAlign: 'right' }}>NET</th>
                      <th style={{ textAlign: 'right' }}>PAID</th>
                      <th style={{ textAlign: 'right' }}>DUE</th>
                      <th style={{ textAlign: 'right' }}>REFUND</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.workload.map((w) => (
                      <tr key={w.testId}>
                        <td><strong>{w.testName}</strong></td>
                        <td style={{ textAlign: 'right' }}>{w.testCount}</td>
                        <td style={{ textAlign: 'right' }}>{rs(w.charges)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(w.discount)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{rs(w.net)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(w.paid)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(w.due)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(w.refund)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'expense' && (
                <table className="qs-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>SR NO</th>
                      <th>VENDOR</th>
                      <th>PURPOSE</th>
                      <th>INVOICE</th>
                      <th style={{ textAlign: 'right' }}>AMOUNT</th>
                      <th>DATE</th>
                      <th>RECORDED BY</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.expense.records.map((e, i) => (
                      <tr key={e.id}>
                        <td>{i + 1}</td>
                        <td><strong>{e.vendor}</strong></td>
                        <td>{e.purpose}</td>
                        <td>{e.invoiceNo || '—'}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{rs(e.amount)}</td>
                        <td>{String(e.date).slice(0, 10)}</td>
                        <td>{e.recordedBy || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'outsource' && (
                <table className="qs-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>SR NO</th>
                      <th>TEST NAME</th>
                      <th>LAB NAME</th>
                      <th>PATIENT NAME</th>
                      <th>STATUS</th>
                      <th>DATE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.outsource.map((o, i) => (
                      <tr key={o.id}>
                        <td>{i + 1}</td>
                        <td><strong>{o.testName}</strong></td>
                        <td>{o.labName}</td>
                        <td>{o.patientName}</td>
                        <td>
                          <span
                            className={`status-pill ${
                              /ready|completed|received/i.test(o.status)
                                ? 'pill-ok'
                                : /pending|sent|ordered/i.test(o.status)
                                  ? 'pill-warn'
                                  : 'pill-muted'
                            }`}
                          >
                            {o.status}
                          </span>
                        </td>
                        <td>{new Date(o.date).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'cpoints' && (
                <table className="qs-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>SR NO</th>
                      <th>COLLECTION POINT</th>
                      <th style={{ textAlign: 'right' }}>PATIENTS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.collectionPoints.map((c, i) => (
                      <tr key={c.id}>
                        <td>{i + 1}</td>
                        <td><strong>{c.name}</strong></td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{c.patients}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'panels' && (
                <table className="qs-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>SR NO</th>
                      <th>PANEL</th>
                      <th style={{ textAlign: 'right' }}>PATIENTS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.panels.map((p, i) => (
                      <tr key={p.id}>
                        <td>{i + 1}</td>
                        <td><strong>{p.name}</strong></td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{p.patients}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'share' && (
                <table className="qs-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>SR NO</th>
                      <th>CONSULTANT NAME</th>
                      <th style={{ textAlign: 'right' }}>TESTS</th>
                      <th style={{ textAlign: 'right' }}>SHARE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.share.map((s, i) => (
                      <tr key={s.consultantId}>
                        <td>{i + 1}</td>
                        <td><strong>{s.consultantName}</strong></td>
                        <td style={{ textAlign: 'right' }}>{s.tests}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{rs(s.share)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'account' && !data.account.gated && (
                <table className="qs-table">
                  <thead>
                    <tr>
                      <th>DATE</th>
                      <th style={{ textAlign: 'right' }}>PATIENTS</th>
                      <th style={{ textAlign: 'right' }}>TOTAL BILL</th>
                      <th style={{ textAlign: 'right' }}>DISCOUNT</th>
                      <th style={{ textAlign: 'right' }}>NET BILL</th>
                      <th style={{ textAlign: 'right' }}>PAID</th>
                      <th style={{ textAlign: 'right' }}>DUE RECVD</th>
                      <th style={{ textAlign: 'right' }}>DUES</th>
                      <th style={{ textAlign: 'right' }}>EXPENSES</th>
                      <th style={{ textAlign: 'right' }}>CASH</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.account.days || []).map((d) => (
                      <tr key={d.date}>
                        <td><strong>{d.date}</strong></td>
                        <td style={{ textAlign: 'right' }}>{d.patients}</td>
                        <td style={{ textAlign: 'right' }}>{rs(d.totalBill)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(d.discount)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(d.netBill)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(d.paid)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(d.dueReceived)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(d.dues)}</td>
                        <td style={{ textAlign: 'right' }}>{rs(d.expenses)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{rs(d.cash)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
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
              <input type="date" value={draftFrom} onChange={(e) => setDraftFrom(e.target.value)} />
            </label>
            <label className="field">
              <span>To</span>
              <input type="date" value={draftTo} onChange={(e) => setDraftTo(e.target.value)} />
            </label>
          </div>

          <div className="wl-filter-group">
            <label className="field">
              <span>Collection Point</span>
              <select value={draftCpId} onChange={(e) => setDraftCpId(e.target.value)}>
                <option value="">All Collection Points</option>
                {cps.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Panel</span>
              <select value={draftPanelId} onChange={(e) => setDraftPanelId(e.target.value)}>
                <option value="">All Panels</option>
                {panels.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="vf-filter-footer">
            <button
              type="button"
              className="btn-outline"
              onClick={() => {
                setDraftFrom(from);
                setDraftTo(to);
                setDraftCpId(cpId);
                setDraftPanelId(panelId);
                setShowFilters(false);
              }}
            >
              CANCEL
            </button>
            <button type="button" className="qs-filter-btn" onClick={applyFilters}>
              🔍 APPLY
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
