import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, api, downloadFile, getActiveApiBase } from '../api';
import { useAuth } from '../auth';
import { flagLabel, fmtDateTime, money, rangeText, type ReportData } from '../clinical';
import ReportPreviewModal from '../components/ReportPreviewModal';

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
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const caseParam = (searchParams.get('case') || '').trim();
  const tokenParam = (searchParams.get('token') || '').trim();

  const [lookupInput, setLookupInput] = useState(caseParam);
  const [publicReport, setPublicReport] = useState<ReportData | null>(null);
  const [cases, setCases] = useState<PatientCase[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reportCaseId, setReportCaseId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setLookupInput(caseParam);
  }, [caseParam]);

  useEffect(() => {
    let cancelled = false;
    setError('');
    setNotice('');

    if (caseParam) {
      if (!tokenParam && !user) {
        setPublicReport(null);
        setLoading(false);
        setError('Please scan the QR code printed on your slip or report (security token is required), or sign in.');
        return () => { cancelled = true; };
      }
      setLoading(true);
      setPublicReport(null);
      const url = tokenParam
        ? `/public/online-report/${encodeURIComponent(caseParam)}?token=${encodeURIComponent(tokenParam)}`
        : `/cases/${encodeURIComponent(caseParam)}/report`;
      api
        .get<ReportData>(url)
        .then((d) => { if (!cancelled) setPublicReport(d); })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof ApiError ? err.message : 'Could not load report for this Case ID.');
          }
        })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }

    if (user?.role === 'Patient') {
      setLoading(true);
      api
        .get<{ cases: PatientCase[] }>('/patient/cases')
        .then((d) => { if (!cancelled) setCases(d.cases); })
        .catch(() => { if (!cancelled) setError('Could not load your reports.'); })
        .finally(() => { if (!cancelled) setLoading(false); });
    } else {
      setCases([]);
      setPublicReport(null);
      setLoading(false);
    }
    return () => { cancelled = true; };
  }, [caseParam, tokenParam, user]);

  function handleLookup(e: FormEvent) {
    e.preventDefault();
    const id = lookupInput.trim();
    if (!id) return;
    navigate(`/online-report?case=${encodeURIComponent(id)}`);
  }

  async function savePdf(caseId: string, isPublic: boolean) {
    setBusyId(caseId);
    setError('');
    setNotice('');
    try {
      const path = isPublic && tokenParam
        ? `/public/online-report/${encodeURIComponent(caseId)}/pdf?token=${encodeURIComponent(tokenParam)}`
        : `/cases/${encodeURIComponent(caseId)}/report.pdf`;
      await downloadFile(path, `report-${caseId}.pdf`);
      setNotice('Report PDF downloaded.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Download failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="sr-page" style={!user ? { minHeight: '100vh', padding: '24px 16px' } : undefined}>
      <div className="sr-card" style={!user ? { maxWidth: 960, margin: '0 auto' } : undefined}>
        <div className="qs-header-row" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 className="qs-heading" style={{ fontSize: '1.3rem' }}>Online Report</h1>
            {user?.role === 'Patient' ? (
              <p className="inv-subtitle">
                Signed in as <strong>{user.fullName}</strong> (Patient Number {user.userid}, MRN {user.mrn})
              </p>
            ) : (
              <p className="inv-subtitle">
                Scan a case QR code or enter a Case ID below to view and download the lab report.
              </p>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {user?.role === 'Patient' && caseParam && (
              <button type="button" className="btn-outline" onClick={() => navigate('/online-report')}>
                All My Reports
              </button>
            )}
            {!user && (
              <Link to="/login" className="btn-outline">Sign In</Link>
            )}
          </div>
        </div>

        {user && user.role !== 'Patient' && (
          <form onSubmit={handleLookup} style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            <input
              type="text"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="Enter Case ID (e.g. 2026120301)"
              style={{ maxWidth: 280 }}
            />
            <button type="submit" className="btn-primary">View Report</button>
          </form>
        )}

        {notice && <p className="toast ok" role="status">{notice}</p>}
        {error && <p className="error">{error}</p>}

        {loading && <p className="muted">Loading report…</p>}

        {/* Case 1: QR scan / ?case= lookup */}
        {!loading && caseParam && publicReport && (
          <div className="report-preview" style={{ marginTop: 8 }}>
            {publicReport.lab.showHeader !== false && (
              <div className="slip-header">
                {publicReport.lab.logoUrl && (
                  <img
                    src={publicReport.lab.logoUrl.startsWith('http') ? publicReport.lab.logoUrl : `${getActiveApiBase()}${publicReport.lab.logoUrl}`}
                    alt="Lab logo"
                    style={{ maxHeight: 60 }}
                  />
                )}
                <h3>{publicReport.lab.name}</h3>
                {publicReport.lab.slogan && <p className="muted">{publicReport.lab.slogan}</p>}
                {publicReport.lab.showContactInfo !== false && (
                  <p className="muted small">
                    {[publicReport.lab.address, publicReport.lab.phone ? `Phone: ${publicReport.lab.phone}` : '', publicReport.lab.email].filter(Boolean).join(' | ')}
                  </p>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <h4 className="slip-copy-label" style={{ margin: 0 }}>
                ONLINE REPORT — CASE {publicReport.case.caseId}
              </h4>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className={`status-pill ${publicReport.ready ? 'pill-ok' : 'pill-warn'}`}>
                  {publicReport.case.status}
                </span>
                {publicReport.ready && !publicReport.printBlockedReason && (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busyId === publicReport.case.caseId}
                    onClick={() => void savePdf(publicReport.case.caseId, true)}
                  >
                    {busyId === publicReport.case.caseId ? 'Downloading…' : 'Download PDF'}
                  </button>
                )}
              </div>
            </div>

            <dl className="saved-grid">
              <dt>Patient</dt><dd>{publicReport.patient.fullName}</dd>
              <dt>Case ID</dt><dd>{publicReport.case.caseId}</dd>
              <dt>MRN</dt><dd>{publicReport.patient.mrn}</dd>
              <dt>Age / Gender</dt><dd>{publicReport.patient.age} {publicReport.patient.ageUnit === 'Y' ? 'Y(s)' : publicReport.patient.ageUnit} / {publicReport.patient.gender}</dd>
              <dt>Collection Point</dt><dd>{publicReport.collectionPoint || '—'}</dd>
              <dt>Panel</dt><dd>{publicReport.panel || '—'}</dd>
              <dt>Consultant</dt><dd>{publicReport.consultant || '—'}</dd>
              <dt>Date</dt><dd>{fmtDateTime(publicReport.case.createdAt)}</dd>
            </dl>

            {publicReport.printBlockedReason && (
              <p className="warning" style={{ marginTop: 12 }}>{publicReport.printBlockedReason}</p>
            )}

            {!publicReport.ready ? (
              <div className="ar-empty-box" style={{ marginTop: 12 }}>
                This report is not ready yet (current status: <strong>{publicReport.case.status}</strong>). Please check back once test results are completed.
              </div>
            ) : (
              <>
                {publicReport.tests.map((t) => (
                  <section key={t.id} style={{ marginTop: 16 }}>
                    <h3 className="report-test-heading">{t.name.toUpperCase()}</h3>
                    {t.department && <p className="muted small">{t.department}</p>}
                    <div className="qs-table-scroll">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Parameter</th>
                            <th>Result</th>
                            <th>Units</th>
                            <th>Reference Range</th>
                            <th>Flag</th>
                          </tr>
                        </thead>
                        <tbody>
                          {t.parameters.map((p) => (
                            <tr key={p.name}>
                              <td>{p.name}</td>
                              <td><strong>{p.value ?? '—'}</strong></td>
                              <td>{p.units || '—'}</td>
                              <td>{rangeText(p.refMin ?? null, p.refMax ?? null, p.units ?? null)}</td>
                              <td className={p.flag ? 'flag-out' : ''}>{flagLabel(p.flag)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                ))}

                {publicReport.signatures.length > 0 && (
                  <div className="report-signatures" style={{ marginTop: 20 }}>
                    {publicReport.signatures.map((s) => (
                      <div key={s.id} className="signature-card">
                        {s.signatureImageUrl && (
                          <img
                            src={s.signatureImageUrl.startsWith('http') ? s.signatureImageUrl : `${getActiveApiBase()}${s.signatureImageUrl}`}
                            alt={s.doctorName}
                            style={{ maxHeight: 45 }}
                          />
                        )}
                        <strong>{s.doctorName}</strong>
                        {s.qualifications && <span className="muted small">{s.qualifications}</span>}
                      </div>
                    ))}
                  </div>
                )}

                {publicReport.lab.showFooter !== false && (
                  <p className="muted small" style={{ marginTop: 18, textAlign: 'center' }}>
                    {publicReport.lab.printFooter || publicReport.footer}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {/* Case 2: Logged-in Patient viewing all their cases */}
        {!loading && !caseParam && user?.role === 'Patient' && (
          cases.length === 0 ? (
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
                                onClick={() => void savePdf(c.case_id, false)}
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
          )
        )}
      </div>
      {reportCaseId && <ReportPreviewModal caseId={reportCaseId} onClose={() => setReportCaseId(null)} />}
    </div>
  );
}
