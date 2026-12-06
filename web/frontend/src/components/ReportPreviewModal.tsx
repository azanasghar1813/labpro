// Report Preview modal (§3.5): a full A4 report — test name heading,
// patient name, age/gender, Case ID, MRN, all parameter values with units
// and ranges, flags, signatures of the active doctors, the original's
// footer wording, "Printed by: <operator> at <date time>", page "1/1",
// QR + barcodes. Before results it says "No Test Ready to Print".
// Options: Show Header / Footer / Stamps / History toggles (Header,
// Footer and History checked and disabled; Stamps toggleable). Buttons:
// Print, WhatsApp, Save PDF, Close — with the same agent behaviour as
// the slip. Save PDF works with no agent running (server-side PDF).
import { useEffect, useState } from 'react';
import { ApiError, api, downloadFile, getActiveApiBase } from '../api';
import { Barcode, flagLabel, fmtDateTime, rangeText, type ReportData } from '../clinical';
import { WhatsAppBox, printCase } from './AgentActions';

export default function ReportPreviewModal({ caseId, onClose }: { caseId: string; onClose: () => void }) {
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showWhatsApp, setShowWhatsApp] = useState(false);
  const [showStamps, setShowStamps] = useState(false);

  useEffect(() => {
    api
      .get<ReportData>(`/cases/${encodeURIComponent(caseId)}/report`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load the report.'));
  }, [caseId]);

  function showResult(message: string, isError: boolean) {
    setNotice(message); setNoticeError(isError);
  }

  async function doPrint() {
    if (data?.printBlockedReason) { showResult(data.printBlockedReason, true); return; }
    setBusy(true); setNotice('');
    try { showResult(await printCase(caseId, 'report'), false); }
    catch (err) { showResult(err instanceof ApiError ? err.message : 'Printing failed.', true); }
    finally { setBusy(false); }
  }

  async function doSavePdf() {
    if (data?.printBlockedReason) { showResult(data.printBlockedReason, true); return; }
    if (!data) return;
    setBusy(true); setNotice('');
    try {
      const sh = data.lab.showHeader === false ? 0 : 1;
      const sf = data.lab.showFooter === false ? 0 : 1;
      const ss = data.lab.showSignature === false ? 0 : 1;
      await downloadFile(
        `/cases/${encodeURIComponent(caseId)}/report.pdf?showHeader=${sh}&showFooter=${sf}&showSignature=${ss}&showStamps=${showStamps ? 1 : 0}&showHistory=1`,
        `report-${caseId}.pdf`,
      );
      showResult('Report PDF downloaded.', false);
    } catch (err) {
      showResult(err instanceof ApiError ? err.message : 'Download failed.', true);
    } finally { setBusy(false); }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Report Preview">
      <div className="modal modal-wide">
        <h2>Report Preview — Case {caseId}</h2>
        {error && <p className="error">{error}</p>}
        {notice && <p className={noticeError ? 'error' : 'toast ok'} role="status">{notice}</p>}
        {data?.printBlockedReason && <p className="warning">{data.printBlockedReason}</p>}
        {!data && !error && <p>Loading report…</p>}
        {data && !data.ready && <p className="warning">No Test Ready to Print</p>}
        {data && data.ready && (
          <div className="report-preview">
            <div className="report-options">
              <label className="checkbox-row"><input type="checkbox" checked={data.lab.showHeader !== false} disabled /> Show Header</label>
              <label className="checkbox-row"><input type="checkbox" checked={data.lab.showFooter !== false} disabled /> Show Footer</label>
              <label className="checkbox-row"><input type="checkbox" checked={showStamps} onChange={(e) => setShowStamps(e.target.checked)} /> Show Stamps</label>
              <label className="checkbox-row"><input type="checkbox" checked disabled /> Show History</label>
            </div>
            {data.lab.showHeader !== false && (
              <div className="slip-header">
                {data.lab.logoUrl && <img src={data.lab.logoUrl.startsWith('http') ? data.lab.logoUrl : `${getActiveApiBase()}${data.lab.logoUrl}`} alt="Lab logo" style={{ maxHeight: 60 }} />}
                <h3>{data.lab.name}</h3>
                {data.lab.slogan && <p className="muted">{data.lab.slogan}</p>}
                {data.lab.showContactInfo !== false && (
                  <p className="muted small">{[data.lab.address, data.lab.phone ? `Phone: ${data.lab.phone}` : '', data.lab.email].filter(Boolean).join(' | ')}</p>
                )}
              </div>
            )}
            <h4 className="slip-copy-label">PATIENT REPORT</h4>
            <dl className="saved-grid">
              <dt>Patient</dt><dd>{data.patient.fullName}</dd>
              <dt>Case ID</dt><dd>{data.case.caseId}</dd>
              <dt>MRN</dt><dd>{data.patient.mrn}</dd>
              <dt>Age / Gender</dt><dd>{data.patient.age} {data.patient.ageUnit === 'Y' ? 'Y(s)' : data.patient.ageUnit} / {data.patient.gender}</dd>
              <dt>Collection Point</dt><dd>{data.collectionPoint || '—'}</dd>
              <dt>Panel</dt><dd>{data.panel || '—'}</dd>
              <dt>Consultant</dt><dd>{data.consultant || '—'}</dd>
              <dt>Date</dt><dd>{fmtDateTime(data.case.createdAt)}</dd>
            </dl>
            {data.tests.map((t) => (
              <section key={t.id}>
                <h3 className="report-test-heading">{t.name.toUpperCase()}</h3>
                {t.department && <p className="muted small">{t.department}</p>}
                <table className="table">
                  <thead><tr><th>Parameter</th><th>Result</th><th>Units</th><th>Reference Range</th><th>Flag</th></tr></thead>
                  <tbody>
                    {t.parameters.map((p) => (
                      <tr key={p.name}>
                        <td>{p.name}</td>
                        <td>{p.value ?? '—'}</td>
                        <td>{p.units || '—'}</td>
                        <td>{rangeText(p.refMin ?? null, p.refMax ?? null, p.units ?? null)}</td>
                        <td className={p.flag ? 'flag-out' : ''}>{flagLabel(p.flag)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
            {data.history && data.history.length > 0 && (
              <div className="history-box">
                <h4>History</h4>
                {data.history.slice(0, 20).map((h) => (
                  <p key={h.id} className="small">{fmtDateTime(h.enteredAt)} — {h.parameter}: {h.value}{h.flag ? ` (${flagLabel(h.flag)})` : ''}{h.enteredBy ? ` — ${h.enteredBy}` : ''}</p>
                ))}
              </div>
            )}
            {data.lab.showSignature !== false && data.signatures.length > 0 && (
              <>
                <h4>Signatures</h4>
                <div className="signature-row">
                  {data.signatures.map((s) => (
                    <div key={s.id} className="signature-block">
                      {s.signatureImageUrl && (
                        <img src={s.signatureImageUrl.startsWith('http') ? s.signatureImageUrl : `${getActiveApiBase()}${s.signatureImageUrl}`} alt={`Signature of ${s.doctorName}`} style={{ maxHeight: 36, maxWidth: 120 }} />
                      )}
                      <strong>{s.doctorName}</strong>
                      {s.qualifications && <div className="muted small">{s.qualifications}</div>}
                    </div>
                  ))}
                </div>
              </>
            )}
            <p><strong>Pathologist: {data.pathologist.name ? `${data.pathologist.name} — ${data.pathologist.state}` : data.pathologist.state}</strong></p>
            {showStamps && <p className="stamp">[ Report Verified ]</p>}
            {data.lab.showFooter !== false && <p className="muted small">{data.footer}</p>}
            <p className="small">Printed by: {data.printedBy} at {fmtDateTime(data.printedAt)}</p>
            <p className="small" style={{ textAlign: 'right' }}>1/1</p>
            <div className="slip-codes">
              <div>
                {data.qrDataUrl && <img src={data.qrDataUrl} alt="QR code — Track Online" width={90} height={90} />}
                <p className="small">Track Online</p>
              </div>
              <Barcode value={data.case.caseId} />
            </div>
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn-primary" disabled={!data || !data.ready || busy} onClick={() => void doPrint()}>Print</button>
          <button type="button" className="btn-outline" disabled={!data || !data.ready} onClick={() => setShowWhatsApp((s) => !s)}>WhatsApp</button>
          <button type="button" className="btn-outline" disabled={!data || !data.ready || busy || !!data?.printBlockedReason} onClick={() => void doSavePdf()}>Save PDF</button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
        {showWhatsApp && data && data.ready && (
          <WhatsAppBox caseId={caseId} kind="report" phone={data.patient.phone || ''} onResult={showResult} />
        )}
      </div>
    </div>
  );
}
