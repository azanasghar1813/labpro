// Search (/search, §3.3): all filters, results table with expandable rows
// (tests with Collected Yes/No, Urgent, status), row Actions menu with
// Edit only in Phase 1 (Slip, Reports, Pay Dues arrive in Phase 2).
// Export/Print belong to Phase 2, so no dead Export/Print buttons are
// rendered here. Quick Search from the top bar lands here via ?quick=.
import { Fragment, useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, fmtDateTime, money, filtersToQuery, type CaseRow, type Filters } from '../clinical';
import CaseFilters from '../components/CaseFilters';
import PayDuesModal from '../components/PayDuesModal';
import RefundModal from '../components/RefundModal';
import ReportPreviewModal from '../components/ReportPreviewModal';
import SlipPreviewModal from '../components/SlipPreviewModal';
import SummaryModal from '../components/SummaryModal';

export default function Search() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(true);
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

  const load = useCallback(async (f: Filters) => {
    setLoading(true);
    setError('');
    try {
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/cases?${filtersToQuery(f)}`);
      setCases(d.cases); setTotal(d.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load cases.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Quick Search from the top bar: filter to the matching row.
  useEffect(() => {
    const quick = searchParams.get('quick');
    if (quick) {
      const f = { ...EMPTY_FILTERS, quick };
      setFilters(f);
      void load(f);
    } else {
      void load(EMPTY_FILTERS);
    }
    // Only run when the quick param changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.get('quick')]);

  // Re-run the search whenever a filter changes (debounced for typing).
  useEffect(() => {
    const t = setTimeout(() => void load(filters), 300);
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

  return (
    <div>
      <h2>Search</h2>
      <CaseFilters
        filters={filters} onChange={(next) => setFilters({ ...next, quick: '' })} onRefresh={() => void load(filters)}
        showFilters={showFilters} onToggleFilters={() => setShowFilters((s) => !s)}
      />
      <div className="form-actions">
        <button type="button" className="btn-outline" onClick={() => setShowSummary(true)}>Summary</button>
      </div>
      {toast && <p className="toast ok" role="status">{toast}</p>}
      {error && <p className="error">{error}</p>}
      <p className="muted">{loading ? 'Searching…' : `${total} record${total === 1 ? '' : 's'} found`}</p>
      {cases.length === 0 && !loading ? (
        <p>No records found.</p>
      ) : (
        <table className="table">
          <thead>
            <tr><th></th><th>Case ID</th><th>Date &amp; Time</th><th>Patient</th><th>Collection Point</th><th>Panel</th><th>Consultant</th><th>Total</th><th>Paid</th><th>Due</th><th>Contact</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <Fragment key={c.id}>
                <tr>
                  <td><button type="button" className="btn-outline" onClick={() => toggle(c.case_id)} aria-label={`Expand ${c.case_id}`}>{expanded.has(c.case_id) ? '−' : '+'}</button></td>
                  <td>{c.case_id}</td>
                  <td>{fmtDateTime(c.created_at)}</td>
                  <td>{c.full_name}</td>
                  <td>{c.collection_point ?? '—'}</td>
                  <td>{c.panel ?? '—'}</td>
                  <td>{c.consultant ?? '—'}</td>
                  <td>{money(c.total)}</td>
                  <td>{money(Number(c.paid) + Number(c.due_paid))}</td>
                  <td>{money(c.balance)}</td>
                  <td>{c.phone ?? '—'}</td>
                  <td>{c.status}</td>
                  <td>
                    <span className="action-buttons">
                      <button type="button" className="btn-outline" onClick={() => setSlipCaseId(c.case_id)}>Slip</button>
                      <button type="button" className="btn-outline" onClick={() => setReportCaseId(c.case_id)}>Reports</button>
                      <button type="button" className="btn-outline" disabled={Number(c.balance) <= 0} title={Number(c.balance) <= 0 ? 'No outstanding balance' : 'Pay Dues'} onClick={() => setPayDuesCase(c)}>Pay Dues</button>
                      <button type="button" className="btn-outline" disabled={Number(c.paid) + Number(c.due_paid) <= 0} title={Number(c.paid) + Number(c.due_paid) <= 0 ? 'Nothing paid to refund' : 'Refund'} onClick={() => setRefundCase(c)}>Refund</button>
                      <button type="button" className="btn-outline" onClick={() => navigate(`/reception/patient-booking?caseId=${c.case_id}`)}>Edit</button>
                    </span>
                  </td>
                </tr>
                {expanded.has(c.case_id) && (
                  <tr key={`${c.id}-tests`} className="expanded-row">
                    <td colSpan={13}>
                      <table className="table">
                        <thead><tr><th>Test</th><th>Charges</th><th>Collected</th><th>Urgent</th><th>Status</th></tr></thead>
                        <tbody>
                          {c.tests.map((t) => (
                            <tr key={t.id}>
                              <td>{t.test_name}</td><td>{money(t.charges)}</td>
                              <td>{t.is_collected ? 'Yes' : 'No'}</td>
                              <td>{t.is_urgent ? 'Yes' : 'No'}</td><td>{t.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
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
