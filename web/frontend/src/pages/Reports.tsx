// Reports (/reports, §3.28): filters date range, Collection Point,
// Consultants, Panel, MR#, Case ID, Patient Name, Phone, Dues Only.
// Lists cases with their reports (Report Preview + Save PDF + Print +
// WhatsApp actions, same agent behaviour as the slip/report previews).
//
// INCLUSION RULE (documented — the original's rule was not determinable:
// AA was excluded while Test Patient Two was listed): a case is listed
// when it is not cancelled AND it has at least one saved result OR any
// payment recorded (Paid > 0 or Due Paid > 0). Dues Only narrows to
// Balance > 0.
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, downloadFile } from '../api';
import { fmtDateTime, money, type CaseRow } from '../clinical';
import { useLookups } from '../components/CaseFilters';
import ReportPreviewModal from '../components/ReportPreviewModal';
import { WhatsAppBox, printCase } from '../components/AgentActions';

interface Filters {
  dateFrom: string; dateTo: string; collectionPointId: string; panelId: string;
  consultantId: string; mrn: string; caseId: string; name: string; phone: string;
  duesOnly: boolean;
}

const EMPTY: Filters = {
  dateFrom: '', dateTo: '', collectionPointId: '', panelId: '', consultantId: '',
  mrn: '', caseId: '', name: '', phone: '', duesOnly: false,
};

export default function Reports() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reportCaseId, setReportCaseId] = useState<string | null>(null);
  const [whatsappCaseId, setWhatsappCaseId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { lookups } = useLookups();

  const load = useCallback(async (f: Filters) => {
    setLoading(true); setError('');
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
      setCases(d.cases); setTotal(d.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(filters), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  function showResult(message: string, isError: boolean) {
    setNotice(message); setNoticeError(isError);
  }

  async function savePdf(c: CaseRow) {
    setBusy(true); setNotice('');
    try {
      await downloadFile(`/cases/${encodeURIComponent(c.case_id)}/report.pdf`, `report-${c.case_id}.pdf`);
      showResult('Report PDF downloaded.', false);
    } catch (err) {
      showResult(err instanceof ApiError ? err.message : 'Download failed.', true);
    } finally { setBusy(false); }
  }

  async function print(c: CaseRow) {
    setBusy(true); setNotice('');
    try { showResult(await printCase(c.case_id, 'report'), false); }
    catch (err) { showResult(err instanceof ApiError ? err.message : 'Printing failed.', true); }
    finally { setBusy(false); }
  }

  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });

  return (
    <div>
      <h2>Reports</h2>
      <div className="filter-bar">
        <div className="filter-actions">
          <button type="button" className="btn-outline" onClick={() => void load(filters)}>Refresh</button>
          <button type="button" className="btn-outline" onClick={() => setFilters(EMPTY)}>Clear Filters</button>
        </div>
        <div className="filter-grid">
          <label>Date From<input type="date" value={filters.dateFrom} onChange={(e) => set({ dateFrom: e.target.value })} /></label>
          <label>Date To<input type="date" value={filters.dateTo} onChange={(e) => set({ dateTo: e.target.value })} /></label>
          <label>Collection Point
            <select value={filters.collectionPointId} onChange={(e) => set({ collectionPointId: e.target.value })}>
              <option value="">All</option>
              {lookups?.collectionPoints.map((cp) => <option key={cp.id} value={cp.id}>{cp.name}</option>)}
            </select>
          </label>
          <label>Consultants
            <select value={filters.consultantId} onChange={(e) => set({ consultantId: e.target.value })}>
              <option value="">All</option>
              {lookups?.consultants.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>Panel
            <select value={filters.panelId} onChange={(e) => set({ panelId: e.target.value })}>
              <option value="">All</option>
              {lookups?.panels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>MR#<input value={filters.mrn} onChange={(e) => set({ mrn: e.target.value })} placeholder="MR#" /></label>
          <label>Case ID<input value={filters.caseId} onChange={(e) => set({ caseId: e.target.value })} placeholder="Case ID" /></label>
          <label>Patient Name<input value={filters.name} onChange={(e) => set({ name: e.target.value })} placeholder="Patient Name" /></label>
          <label>Phone<input value={filters.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="Phone" /></label>
          <label className="checkbox-row"><input type="checkbox" checked={filters.duesOnly} onChange={(e) => set({ duesOnly: e.target.checked })} /> Dues Only</label>
        </div>
      </div>
      {notice && <p className={noticeError ? 'error' : 'toast ok'} role="status">{notice}</p>}
      {error && <p className="error">{error}</p>}
      <p className="muted">{loading ? 'Loading…' : `${total} record${total === 1 ? '' : 's'} found`}</p>
      <p className="muted small">
        A case is listed when it is not cancelled and has at least one saved result or any payment recorded (Paid &gt; 0 or Due Paid &gt; 0).
      </p>
      {cases.length === 0 && !loading ? (
        <p>No records found.</p>
      ) : (
        <table className="table">
          <thead>
            <tr><th>Case ID</th><th>Date &amp; Time</th><th>Patient</th><th>MR#</th><th>Collection Point</th><th>Panel</th><th>Consultant</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c.id}>
                <td>{c.case_id}</td>
                <td>{fmtDateTime(c.created_at)}</td>
                <td>{c.full_name}</td>
                <td>{c.mrn}</td>
                <td>{c.collection_point ?? '—'}</td>
                <td>{c.panel ?? '—'}</td>
                <td>{c.consultant ?? '—'}</td>
                <td>{money(c.total)}</td>
                <td>{money(Number(c.paid) + Number(c.due_paid))}</td>
                <td>{money(c.balance)}</td>
                <td>{c.status}</td>
                <td>
                  <span className="action-buttons">
                    <button type="button" className="btn-outline" onClick={() => setReportCaseId(c.case_id)}>Report Preview</button>
                    <button type="button" className="btn-outline" disabled={busy} onClick={() => void savePdf(c)}>Save PDF</button>
                    <button type="button" className="btn-outline" disabled={busy} onClick={() => void print(c)}>Print</button>
                    <button type="button" className="btn-outline" onClick={() => setWhatsappCaseId(whatsappCaseId === c.case_id ? null : c.case_id)}>WhatsApp</button>
                  </span>
                  {whatsappCaseId === c.case_id && (
                    <WhatsAppBox caseId={c.case_id} kind="report" phone={c.whatsapp_no || c.phone || ''} onResult={showResult} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {reportCaseId && <ReportPreviewModal caseId={reportCaseId} onClose={() => setReportCaseId(null)} />}
    </div>
  );
}
