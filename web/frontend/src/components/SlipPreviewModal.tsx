import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api, downloadFile, getActiveApiBase } from '../api';
import { fmtDateTime, type SlipData } from '../clinical';
import { WhatsAppBox, printCase } from './AgentActions';

async function probePrintingAgent(timeoutMs = 2000): Promise<{ installed: boolean; version?: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('http://127.0.0.1:59160/status', { signal: controller.signal });
    if (!res.ok) return { installed: false };
    let body: { version?: string } = {};
    try { body = await res.json(); } catch { /* plain text */ }
    return { installed: true, version: body.version || null };
  } catch {
    return { installed: false };
  } finally {
    clearTimeout(timer);
  }
}

function SlipReceiptBlock({ data, isLabCopy }: { data: SlipData; isLabCopy?: boolean }) {
  const p = data.patient;
  const c = data.case;
  const sexShort = p.gender ? p.gender.charAt(0).toUpperCase() : '—';
  const ageSex = `${p.age ?? '—'} ${p.ageUnit || 'Y'}/ ${sexShort}`;
  const dueStr = c.dueAt ? fmtDateTime(c.dueAt) : '—';
  const regStr = c.createdAt ? fmtDateTime(c.createdAt) : '—';

  return (
    <section className="slip-doc-section" aria-label={isLabCopy ? 'LAB COPY' : 'PATIENT COPY'}>
      {isLabCopy ? (
        <div className="slip-lab-copy-banner">** LAB COPY **</div>
      ) : (
        <div className="slip-doc-top">
          <div className="slip-doc-brand">
            {data.lab.logoUrl && (
              <img
                src={data.lab.logoUrl.startsWith('http') ? data.lab.logoUrl : `${getActiveApiBase()}${data.lab.logoUrl}`}
                alt={data.lab.name}
                className="slip-doc-logo"
              />
            )}
            <div>
              <h3 className="slip-doc-labname">{data.lab.name}</h3>
              {data.lab.slogan && <p className="slip-doc-slogan">{data.lab.slogan}</p>}
            </div>
          </div>
          {data.qrDataUrl && (
            <div className="slip-doc-qr-box">
              <img src={data.qrDataUrl} alt="QR code — Track Online" width={76} height={76} />
              <span>Track Online</span>
            </div>
          )}
        </div>
      )}

      <table className="slip-grid-table">
        <tbody>
          <tr>
            <th>Pt. Name</th><td>{p.fullName}</td>
            <th>Age/Sex</th><td>{ageSex}</td>
          </tr>
          <tr>
            <th>Phone</th><td>{p.phone || '—'}</td>
            <th>Consultant</th><td>{data.consultant || 'Self'}</td>
          </tr>
          <tr>
            <th>Reg. Place</th><td>{data.collectionPoint || '—'}</td>
            <th>Panel</th><td>{data.panel || '—'}</td>
          </tr>
          <tr>
            <th>Reg. Time</th><td>{regStr}</td>
            <th>Specimen</th><td>{c.specimen || 'Taken in Lab'}</td>
          </tr>
        </tbody>
      </table>

      <div className="slip-id-bar">
        <div>Case ID: {c.caseId}</div>
        <div>MRN: {p.mrn}</div>
      </div>

      <table className="slip-tests-table">
        <thead>
          <tr>
            <th style={{ width: 32 }}>#</th>
            <th>Test(s)</th>
            <th style={{ width: 175 }}>Due date</th>
            <th style={{ width: 90, textAlign: 'right' }}>Charges</th>
          </tr>
        </thead>
        <tbody>
          {data.tests.map((t, idx) => (
            <tr key={t.id}>
              <td>{idx + 1}</td>
              <td>{t.name}</td>
              <td>{dueStr}</td>
              <td style={{ textAlign: 'right' }}>{Number(t.charges).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="slip-bottom-row">
        <div className="slip-bottom-left">
          <div className="slip-balance-box">
            Balance: {Number(c.balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="slip-printed-by">
            Slip Printed by: {data.printedBy || 'Admin'}
          </div>
        </div>
        <table className="slip-totals-table">
          <tbody>
            <tr>
              <th>Total Bill</th>
              <td>{Number(c.total).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
            <tr>
              <th>Discount</th>
              <td>{Number(c.discountAmount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
            <tr>
              <th>Net Bill</th>
              <td>{Number(c.net).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
            <tr>
              <th>Paid</th>
              <td>{Number(c.paid).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {!isLabCopy && (
        <>
          <div className="slip-online-box">
            You can view your report online by scanning the QR Code on this slip.
          </div>
          {data.lab.showContactInfo !== false && (
            <div className="slip-contact-footer">
              {[data.lab.address, data.lab.phone ? `Contact: ${data.lab.phone}` : ''].filter(Boolean).join(' | ')}
            </div>
          )}
        </>
      )}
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
  const [printAgent, setPrintAgent] = useState<{ installed: boolean; version?: string | null } | null>(null);

  useEffect(() => {
    api
      .get<SlipData>(`/cases/${encodeURIComponent(caseId)}/slip`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load the slip.'));
    probePrintingAgent().then(setPrintAgent);
  }, [caseId]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Slip Preview"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal slip-preview-modal">
        <div className="slip-modal-topbar">
          <h2 className="slip-modal-title">Slip Preview</h2>
          <div className="slip-modal-actions">
            {printAgent === null && (
              <span className="psaved-agent-pill is-checking">Checking…</span>
            )}
            {printAgent?.installed && (
              <span className="psaved-agent-pill is-ok">
                <span className="psaved-live-dot" aria-hidden="true" />
                Printing agent working
              </span>
            )}
            {printAgent && !printAgent.installed && (
              <Link to="/home" className="psaved-agent-pill is-warn">
                ⚠ Install agent
              </Link>
            )}

            <button type="button" className="slip-act-btn" disabled={!data || busy} onClick={() => void doPrint()}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" />
              </svg>
              Print
            </button>
            <button type="button" className="slip-act-btn is-green" disabled={!data} onClick={() => setShowWhatsApp((s) => !s)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
              WhatsApp
            </button>
            <button type="button" className="slip-act-btn is-green" disabled={!data || busy || !!data?.printBlockedReason} onClick={() => void doDownload()}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              Download
            </button>
            <button type="button" className="psaved-close" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </div>

        {error && <p className="error">{error}</p>}
        {notice && <p className={noticeError ? 'error' : 'toast ok'} role="status">{notice}</p>}
        {data?.printBlockedReason && <p className="warning">{data.printBlockedReason}</p>}

        {showWhatsApp && data && (
          <WhatsAppBox caseId={caseId} kind="slip" phone={data.patient.whatsappNo || data.patient.phone || ''} onResult={showResult} />
        )}

        <div className="slip-paper-scroll">
          {!data && !error && <p className="muted" style={{ padding: '1rem' }}>Loading slip…</p>}
          {data && (
            <div className="slip-paper">
              <SlipReceiptBlock data={data} />
              {data.lab.defaultSlipTemplate !== 2 && (
                <>
                  <hr className="slip-tear-line" />
                  <SlipReceiptBlock data={data} isLabCopy />
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
