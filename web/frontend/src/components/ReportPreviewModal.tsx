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
import { ApiError, api, downloadFile } from '../api';
import { type ReportData } from '../clinical';
import { WhatsAppBox, printCase } from './AgentActions';
import ReportSheet from './ReportSheet';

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
            <ReportSheet data={data} showStamps={showStamps} />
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
