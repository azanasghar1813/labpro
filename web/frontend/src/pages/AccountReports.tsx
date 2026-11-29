// Account Reports (§3.17): all 8 tabs with real data from the database —
// Department, Workload, Expense, Outsource, C-Points, Panels, Share,
// Account. The Account tab keeps the original's gate: it shows nothing
// until a collection point is selected, and then only that point's data.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { PageMessages } from './admin-common';

interface DeptRow { department: string; records: number; tests: number }
interface WorkloadRow { testId: number; testName: string; testCount: number; charges: number; discount: number; net: number; paid: number; due: number; refund: number }
interface ExpenseRow { id: number; vendor: string; purpose: string; invoiceNo: string | null; amount: number; date: string; recordedBy: string | null }
interface OutsourceRow { id: number; testName: string; labName: string; patientName: string; status: string; date: string; caseId: string }
interface CountRow { id: number; name: string; patients: number }
interface ShareRow { consultantId: number; consultantName: string; tests: number; share: number }
interface AccountDay { date: string; patients: number; totalBill: number; discount: number; netBill: number; paid: number; dueReceived: number; dues: number; expenses: number; cash: number }
interface AccountData { gated: boolean; message?: string; collectionPoint?: { id: number; name: string }; days?: AccountDay[]; totals?: { days: number; patients: number; totalBill: number; discount: number; netBill: number; paid: number; dueReceived: number; dues: number; expenses: number; cash: number } }
interface ReportData {
  from: string; to: string;
  department: DeptRow[]; workload: WorkloadRow[];
  expense: { total: number; records: ExpenseRow[] };
  outsource: OutsourceRow[]; collectionPoints: CountRow[]; panels: CountRow[];
  share: ShareRow[]; account: AccountData;
}
interface CollectionPoint { id: number; name: string }
interface Panel { id: number; name: string }

type Tab = 'department' | 'workload' | 'expense' | 'outsource' | 'cpoints' | 'panels' | 'share' | 'account';
const TABS: { key: Tab; label: string }[] = [
  { key: 'department', label: 'Department' },
  { key: 'workload', label: 'Workload' },
  { key: 'expense', label: 'Expense' },
  { key: 'outsource', label: 'Outsource' },
  { key: 'cpoints', label: 'C-Points' },
  { key: 'panels', label: 'Panels' },
  { key: 'share', label: 'Share' },
  { key: 'account', label: 'Account' },
];

function today() { return new Date().toISOString().slice(0, 10); }
const rs = (n: number) => `Rs ${Number(n || 0).toFixed(2)}`;

export default function AccountReports() {
  const [tab, setTab] = useState<Tab>('department');
  const [data, setData] = useState<ReportData | null>(null);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [cpId, setCpId] = useState('');
  const [panelId, setPanelId] = useState('');
  const [cps, setCps] = useState<CollectionPoint[]>([]);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const q = new URLSearchParams({ dateFrom: from, dateTo: to });
      if (cpId) q.set('collectionPointId', cpId);
      if (panelId) q.set('panelId', panelId);
      const d = await api.get<ReportData>(`/account-reports?${q.toString()}`);
      setData(d);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load account reports.');
    } finally { setLoading(false); }
  }

  useEffect(() => {
    api.get<{ collectionPoints: CollectionPoint[] }>('/collection-points').then((d) => setCps(d.collectionPoints)).catch(() => {});
    api.get<{ panels: Panel[] }>('/panels').then((d) => setPanels(d.panels)).catch(() => {});
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <h2>Account Reports</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Collection Point
          <select value={cpId} onChange={(e) => setCpId(e.target.value)}>
            <option value="">All Collection Points</option>
            {cps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Panel
          <select value={panelId} onChange={(e) => setPanelId(e.target.value)}>
            <option value="">All Panels</option>
            {panels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <button type="button" className="btn-outline" onClick={() => void load()}>Show</button>
        <button type="button" className="btn-outline" onClick={() => window.print()}>Print</button>
      </div>
      <div className="login-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" className={`tab${tab === t.key ? ' active' : ''}`} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>
      {loading ? <p>Loading account reports…</p> : !data ? <p>Could not load account reports.</p> : (
        <>
          {tab === 'department' && (
            data.department.length === 0 ? <p>No records found for the selected period.</p> : (
              <table className="table">
                <thead><tr><th>Sr No</th><th>Department</th><th>Records</th><th>Tests</th></tr></thead>
                <tbody>
                  {data.department.map((d, i) => (
                    <tr key={d.department}><td>{i + 1}</td><td>{d.department}</td><td>{d.records}</td><td>{d.tests}</td></tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          {tab === 'workload' && (
            data.workload.length === 0 ? <p>No records found for the selected period.</p> : (
              <table className="table">
                <thead><tr><th>Test Name</th><th>Number of Tests</th><th>Charges</th><th>Discount</th><th>Net Charges</th><th>Paid</th><th>Due</th><th>Refund</th></tr></thead>
                <tbody>
                  {data.workload.map((w) => (
                    <tr key={w.testId}>
                      <td>{w.testName}</td><td>{w.testCount}</td><td>{rs(w.charges)}</td><td>{rs(w.discount)}</td>
                      <td>{rs(w.net)}</td><td>{rs(w.paid)}</td><td>{rs(w.due)}</td><td>{rs(w.refund)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          {tab === 'expense' && (
            <>
              <p className="muted">Total Expenses: {rs(data.expense.total)} ({data.expense.records.length} record{data.expense.records.length === 1 ? '' : 's'})</p>
              {data.expense.records.length === 0 ? <p>No expenses for the selected period.</p> : (
                <table className="table">
                  <thead><tr><th>Sr No</th><th>Vendor</th><th>Purpose</th><th>Invoice</th><th>Amount</th><th>Date</th><th>Recorded By</th></tr></thead>
                  <tbody>
                    {data.expense.records.map((e, i) => (
                      <tr key={e.id}><td>{i + 1}</td><td>{e.vendor}</td><td>{e.purpose}</td><td>{e.invoiceNo || '—'}</td><td>{rs(e.amount)}</td><td>{String(e.date).slice(0, 10)}</td><td>{e.recordedBy || '—'}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
          {tab === 'outsource' && (
            data.outsource.length === 0 ? <p>No outsourced tests for the selected period.</p> : (
              <table className="table">
                <thead><tr><th>Sr No</th><th>Test Name</th><th>Lab Name</th><th>Patient Name</th><th>Status</th><th>Date</th></tr></thead>
                <tbody>
                  {data.outsource.map((o, i) => (
                    <tr key={o.id}><td>{i + 1}</td><td>{o.testName}</td><td>{o.labName}</td><td>{o.patientName}</td><td>{o.status}</td><td>{new Date(o.date).toLocaleDateString()}</td></tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          {tab === 'cpoints' && (
            data.collectionPoints.length === 0 ? <p>No collection point activity for the selected period.</p> : (
              <table className="table">
                <thead><tr><th>Sr No</th><th>Collection Point</th><th>Patients</th></tr></thead>
                <tbody>
                  {data.collectionPoints.map((c, i) => (
                    <tr key={c.id}><td>{i + 1}</td><td>{c.name}</td><td>{c.patients}</td></tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          {tab === 'panels' && (
            data.panels.length === 0 ? <p>No panel activity for the selected period.</p> : (
              <table className="table">
                <thead><tr><th>Sr No</th><th>Panel</th><th>Patients</th></tr></thead>
                <tbody>
                  {data.panels.map((p, i) => (
                    <tr key={p.id}><td>{i + 1}</td><td>{p.name}</td><td>{p.patients}</td></tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          {tab === 'share' && (
            data.share.length === 0 ? <p>No consultant shares for the selected period.</p> : (
              <table className="table">
                <thead><tr><th>Sr No</th><th>Consultant Name</th><th>Tests</th><th>Share</th></tr></thead>
                <tbody>
                  {data.share.map((s, i) => (
                    <tr key={s.consultantId}><td>{i + 1}</td><td>{s.consultantName}</td><td>{s.tests}</td><td>{rs(s.share)}</td></tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          {tab === 'account' && (
            data.account.gated ? (
              <p>Please select a collection point first.</p>
            ) : (
              <>
                <p className="muted">
                  Collection Point: <strong>{data.account.collectionPoint?.name}</strong>
                  {data.account.totals && (
                    <> — Days {data.account.totals.days}, Patients {data.account.totals.patients}, Net {rs(data.account.totals.netBill)}, Paid {rs(data.account.totals.paid)}, Dues {rs(data.account.totals.dues)}, Expenses {rs(data.account.totals.expenses)}, Cash in Hand {rs(data.account.totals.cash)}</>
                  )}
                </p>
                {(data.account.days?.length || 0) === 0 ? <p>No activity for this collection point in the selected period.</p> : (
                  <table className="table">
                    <thead><tr><th>Date</th><th>Patients</th><th>Total Bill</th><th>Discount</th><th>Net Bill</th><th>Paid</th><th>Due Received</th><th>Dues</th><th>Expenses</th><th>Cash</th></tr></thead>
                    <tbody>
                      {(data.account.days || []).map((d) => (
                        <tr key={d.date}>
                          <td>{d.date}</td><td>{d.patients}</td><td>{rs(d.totalBill)}</td><td>{rs(d.discount)}</td>
                          <td>{rs(d.netBill)}</td><td>{rs(d.paid)}</td><td>{rs(d.dueReceived)}</td>
                          <td>{rs(d.dues)}</td><td>{rs(d.expenses)}</td><td>{rs(d.cash)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )
          )}
        </>
      )}
    </div>
  );
}
