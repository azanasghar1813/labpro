// Slip Preview modal (§3.3): opens on /search without changing the URL.
// Buttons: Print / WhatsApp / Download / Close. The slip shows TWO copies
// (Lab Copy + Patient Copy), a QR code "Track Online" linking to the
// online-report page, lab header, patient + case details, tests + billing.
// SECURITY FIX (§5 #16): the patient's online-report login (Patient
// Number + Password) is NEVER printed on the slip — access is via the QR
// link only. The original's typos (§5 #17) are not reproduced either.
// Download works with no agent running (server-side PDF); Print degrades
// gracefully when the Printing Agent is not installed.
import { useEffect, useState } from 'react';
import { ApiError, api, downloadFile } from '../api';
import { Barcode, fmtDateTime, money, type SlipData } from '../clinical';
import { WhatsAppBox, printCase, useAgentStatus } from './AgentActions';

function SlipCopy({ data, label }: { data: SlipData; label: string }) {
  const p = data.patient;
  const c = data.case;
  return (
    <section className="slip-copy" aria-label={label}>
      <div className="slip-header">
        <h3>{data.lab.name}</h3>
        {data.lab.slogan && <p className="muted">{data.lab.slogan}</p>}
        <p className="muted small">{[data.lab.address, data.lab.phone ? `Phone: ${data.lab.phone}` : '', data.lab.email].filter(Boolean).join(' | ')}</p>
      </div>
      <h4 className="slip-copy-label">{label}</h4>
      <dl className="saved-grid">
        <dt>Patient</dt><dd>{p.fullName}</dd>
        <dt>Case ID</dt><dd>{c.caseId}</dd>
        <dt>MRN</dt><dd>{p.mrn}</dd>
        <dt>Date</dt><dd>{fmtDateTime(c.createdAt)}</dd>
        <dt>Age / Gender</dt><dd>{p.age} {p.ageUnit === 'Y' ? 'Y(s)' : p.ageUnit} / {p.gender}</dd>
        <dt>Phone</dt><dd>{p.phone || '—'}</dd>
        <dt>Collection Point</dt><dd>{data.collectionPoint || '—'}</dd>
        <dt>Panel</dt><dd>{data.panel || '—'}</dd>
        <dt>Consultant</dt><dd>{data.consultant || '—'}</dd>
        <dt>Due Date</dt><dd>{c.dueAt ? fmtDateTime(c.dueAt) : '—'}</dd>
      </dl>
      <table className="table">
        <thead><tr><th>Test</th><th>Charges</th><th>Discount</th><th>Net</th></tr></thead>
        <tbody>
          {data.tests.map((t) => (
            <tr key={t.id}><td>{t.name}</td><td>{money(t.charges)}</td><td>{money(t.discount)}</td><td>{money(t.net)}</td></tr>
          ))}
        </tbody>
      </table>
      <dl className="saved-grid">
        <dt>Total</dt><dd>{money(c.total)}</dd>
        <dt>Discount</dt><dd>{money(c.discountAmount)}</dd>
        <dt>Net Bill</dt><dd>{money(c.net)}</dd>
        <dt>Paid</dt><dd>{money(c.paid)}</dd>
        <dt>Due Paid</dt><dd>{money(c.duePaid)}</dd>
        <dt>Balance</dt><dd><strong>{money(c.balance)}</strong></dd>
      </dl>
      <div className="slip-codes">
        <div>
          {data.qrDataUrl && <img src={data.qrDataUrl} alt="QR code — Track Online" width={110} height={110} />}
          <p className="small">Track Online — scan to view your report</p>
          <p className="small muted">{data.reportUrl}</p>
        </div>
        <Barcode value={c.caseId} />
      </div>
    </section>
  );
}

export default function SlipPreviewModal({ caseId, onClose }: { caseId: string; onClose: () => void }) {
  const [data, setData] = useState<SlipData | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showWhatsApp, setShowWhatsApp] = useState(false);
  const { status } = useAgentStatus();

  useEffect(() => {
    api
      .get<SlipData>(`/cases/${encodeURIComponent(caseId)}/slip`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load the slip.'));
  }, [caseId]);

  function showResult(message: string, isError: boolean) {
    setNotice(message); setNoticeError(isError);
  }

  async function doPrint() {
    if (data?.printBlockedReason) { showResult(data.printBlockedReason, true); return; }
    setBusy(true); setNotice('');
    try {
      showResult(await printCase(caseId, 'slip'), false);
    } catch (err) {
      showResult(err instanceof ApiError ? err.message : 'Printing failed.', true);
    } finally { setBusy(false); }
  }

  async function doDownload() {
    if (data?.printBlockedReason) { showResult(data.printBlockedReason, true); return; }
    setBusy(true); setNotice('');
    try {
      await downloadFile(`/cases/${encodeURIComponent(caseId)}/slip.pdf`, `slip-${caseId}.pdf`);
      showResult('Slip PDF downloaded.', false);
    } catch (err) {
      showResult(err instanceof ApiError ? err.message : 'Download failed.', true);
    } finally { setBusy(false); }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Slip Preview">
      <div className="modal modal-wide">
        <h2>Slip Preview — Case {caseId}</h2>
        {error && <p className="error">{error}</p>}
        {notice && <p className={noticeError ? 'error' : 'toast ok'} role="status">{notice}</p>}
        {data?.printBlockedReason && <p className="warning">{data.printBlockedReason}</p>}
        {!data && !error && <p>Loading slip…</p>}
        {data && (
          <>
            {data.lab.defaultSlipTemplate !== 2 && (
              <>
                <SlipCopy data={data} label="LAB COPY" />
                <hr />
              </>
            )}
            <SlipCopy data={data} label="PATIENT COPY" />
          </>
        )}
        <div className="form-actions">
          <button type="button" className="btn-primary" disabled={!data || busy} onClick={() => void doPrint()}>
            Print{status && !status.printing.installed ? ' (agent not installed)' : ''}
          </button>
          <button type="button" className="btn-outline" disabled={!data} onClick={() => setShowWhatsApp((s) => !s)}>WhatsApp</button>
          <button type="button" className="btn-outline" disabled={!data || busy || !!data?.printBlockedReason} onClick={() => void doDownload()}>Download</button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
        {showWhatsApp && data && (
          <WhatsAppBox caseId={caseId} kind="slip" phone={data.patient.whatsappNo || data.patient.phone || ''} onResult={showResult} />
        )}
      </div>
    </div>
  );
}
