import { useEffect, useState } from 'react';
import { ApiError, api, downloadFile } from '../api';
import { useAuth } from '../auth';
import { money } from '../clinical';
import ReportPreviewModal from '../components/ReportPreviewModal';

// Online-report view for Patient logins. It shows the patient's own identity
// and their own cases only, fetched live from the API, with Report Preview
// and Save PDF actions when a case is ready.
interface PatientCase {
  case_id: string;
  status: string;
  total: number;
  net: number;
  paid: number;
  balance: number;
  created_at: string;
}

export default function PatientReport() {
  const { user } = useAuth();
  const [cases, setCases] = useState<PatientCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reportCaseId, setReportCaseId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ cases: PatientCase[] }>('/patient/cases')
      .then((d) => { if (!cancelled) setCases(d.cases); })
      .catch(() => { if (!cancelled) setError('Could not load your reports.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  async function savePdf(caseId: string) {
    setBusyId(caseId);
    setError('');
    setNotice('');
    try {
      await downloadFile(`/cases/${encodeURIComponent(caseId)}/report.pdf`, `report-${caseId}.pdf`);
      setNotice('Report PDF downloaded.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Download failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="sr-page">
      <div className="sr-card">
        <div className="qs-header-row">
          <div>
            <h1 className="qs-heading" style={{ fontSize: '1.3rem' }}>Online Report</h1>
            <p className="inv-subtitle">
              Signed in as <strong>{user?.fullName}</strong> (Patient Number {user?.userid}, MRN {user?.mrn})
            </p>
          </div>
        </div>
        {notice && <p className="toast ok" role="status">{notice}</p>}
        {error && <p className="error">{error}</p>}
        {loading ? (
          <p className="muted">Loading your reports…</p>
        ) : cases.length === 0 ? (
          <div className="ar-empty-box">
            No reports available yet. Your reports will appear here once a case is ready.
          </div>
        ) : (
          <div className="qs-table-card">
            <div className="qs-table-scroll">
              <table className="qs-table">
                <thead>
                  <tr>
                    <th>CASE ID</th>
                    <th>DATE</th>
                    <th>STATUS</th>
                    <th style={{ textAlign: 'right' }}>TOTAL</th>
                    <th style={{ textAlign: 'right' }}>PAID</th>
                    <th style={{ textAlign: 'right' }}>BALANCE</th>
                    <th style={{ textAlign: 'center' }}>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map((c) => {
                    const ready = c.status === 'READY' || c.status === 'PRINTED';
                    return (
                      <tr key={c.case_id}>
                        <td><strong>{c.case_id}</strong></td>
                        <td>{new Date(c.created_at).toLocaleString()}</td>
                        <td>
                          <span className={`status-pill ${ready ? 'pill-ok' : 'pill-warn'}`}>
                            {c.status}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>{money(c.net ?? c.total)}</td>
                        <td style={{ textAlign: 'right' }}>{money(c.paid)}</td>
                        <td style={{ textAlign: 'right' }}>{money(c.balance)}</td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="action-buttons">
                            <button
                              type="button"
                              className="btn-outline"
                              onClick={() => setReportCaseId(c.case_id)}
                            >
                              Preview
                            </button>
                            <button
                              type="button"
                              className="btn-outline"
                              disabled={!ready || busyId === c.case_id}
                              onClick={() => void savePdf(c.case_id)}
                            >
                              {busyId === c.case_id ? 'Downloading…' : 'Save PDF'}
                            </button>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      {reportCaseId && <ReportPreviewModal caseId={reportCaseId} onClose={() => setReportCaseId(null)} />}
    </div>
  );
}
