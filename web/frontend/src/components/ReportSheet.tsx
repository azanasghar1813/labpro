import { getActiveApiBase } from '../api';
import { Barcode, fmtDateTime, rangeText, type ReportData } from '../clinical';

interface ReportSheetProps {
  data: ReportData;
  showStamps?: boolean;
}

function flagArrow(flag: string): string {
  const f = (flag || '').toUpperCase();
  if (f === 'H' || f === 'CH' || f === 'HIGH') return '▲';
  if (f === 'L' || f === 'CL' || f === 'LOW') return '▼';
  return '';
}

export default function ReportSheet({ data, showStamps }: ReportSheetProps) {
  const p = data.patient;
  const c = data.case;
  const sexShort = p.gender ? p.gender.charAt(0).toUpperCase() : '—';
  const ageSex = `${p.age ?? '—'} ${p.ageUnit === 'Y' || !p.ageUnit ? 'Y(s)' : p.ageUnit}/ ${sexShort}`;
  const regDateStr = fmtDateTime(c.createdAt);
  const printDateStr = fmtDateTime(data.printedAt);

  return (
    <div className="rpt-sheet">
      {/* Top Header: Lab Brand + Barcodes + QR */}
      {data.lab.showHeader !== false && (
        <div className="rpt-top-header">
          <div className="rpt-brand">
            {data.lab.logoUrl && (
              <img
                src={data.lab.logoUrl.startsWith('http') ? data.lab.logoUrl : `${getActiveApiBase()}${data.lab.logoUrl}`}
                alt={data.lab.name}
                className="rpt-logo"
              />
            )}
            <div>
              <h2 className="rpt-lab-name">{data.lab.name}</h2>
              {data.lab.slogan && <p className="rpt-lab-slogan">{data.lab.slogan}</p>}
            </div>
          </div>

          <div className="rpt-top-codes">
            <div className="rpt-mini-barcodes">
              <div className="rpt-mini-code-row">
                <span>Patient Number:</span>
                <Barcode value={p.patientNumber || p.mrn} />
              </div>
              <div className="rpt-mini-code-row">
                <span>Case Number:</span>
                <Barcode value={c.caseId} />
              </div>
            </div>
            {data.qrDataUrl && (
              <div className="rpt-qr-frame">
                <img src={data.qrDataUrl} alt="Report QR" width={68} height={68} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Case ID / MRN / Registered At / Address Bar */}
      <div className="rpt-id-strip">
        <div className="rpt-id-left">
          <div><strong>Case ID</strong> : {c.caseId}</div>
          <div><strong>MR Number</strong> : {p.mrn}</div>
        </div>
        <div className="rpt-id-right">
          <div><strong>Registered At</strong> : {data.collectionPoint || data.lab.name}</div>
          <div><strong>Pt. Address</strong> : {p.address || '—'}</div>
        </div>
      </div>

      <div className="rpt-crimson-rule" />

      {/* 3-Column Details Strip */}
      <div className="rpt-details-grid">
        <div className="rpt-detail-col">
          <h4>PATIENT DETAILS</h4>
          <div><strong>Name</strong> : {p.fullName}</div>
          <div><strong>Age</strong> : {ageSex}</div>
          <div><strong>Phone</strong> : {p.phone || '—'}</div>
          <div><strong>CNIC</strong> : {p.cnic || '—'}</div>
        </div>

        <div className="rpt-detail-col">
          <h4>SPECIMEN DETAIL</h4>
          <div><strong>Specimen</strong> : {c.specimen || 'Taken in Lab'}</div>
          <div><strong>Reg. Date</strong> : {regDateStr}</div>
          <div><strong>Date Print</strong> : {printDateStr}</div>
        </div>

        <div className="rpt-detail-col">
          <h4>PHYSICIAN DETAILS</h4>
          <div><strong>Reference</strong> : {data.consultant || 'Self'}</div>
          <div><strong>Reg. Place</strong> : {data.collectionPoint || '—'}</div>
        </div>
      </div>

      <div className="rpt-crimson-rule" />

      {/* Test Result Sections */}
      <div className="rpt-tests-wrap">
        {data.tests.map((t) => (
          <section key={t.id} className="rpt-test-section">
            <h3 className="rpt-test-heading">{t.name.toUpperCase()}</h3>
            <table className="rpt-table">
              <thead>
                <tr>
                  <th style={{ width: '34%' }}>TEST</th>
                  <th style={{ width: '24%' }}>NORMAL RANGE</th>
                  <th style={{ width: '16%' }}>UNITS</th>
                  <th style={{ width: '26%', textAlign: 'center' }}>
                    CURRENT RESULT
                    <div className="rpt-th-sub">{regDateStr}</div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {t.parameters.map((param) => {
                  const arrow = flagArrow(param.flag);
                  const isOut = Boolean(arrow || (param.flag && param.flag !== 'NORMAL'));
                  return (
                    <tr key={param.name}>
                      <td>{param.name}</td>
                      <td>{rangeText(param.refMin ?? null, param.refMax ?? null, null)}</td>
                      <td>{param.units || '—'}</td>
                      <td className={`rpt-val-cell ${isOut ? 'is-abnormal' : ''}`}>
                        <span>{param.value ?? '—'}</span>
                        {arrow && <span className="rpt-flag-arrow">{arrow}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {t.parameters.some((param) => param.comments) && (
              <div className="rpt-test-comments">
                {t.parameters.filter((param) => param.comments).map((param) => (
                  <p key={param.name}>
                    {t.parameters.length > 1 ? <strong>{param.name}: </strong> : null}
                    {param.comments}
                  </p>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      {showStamps && (
        <div className="rpt-stamp-box">LAB VERIFIED STAMP</div>
      )}

      {/* Footer Note + Signatures + Lab Address Box */}
      <div className="rpt-footer-area">
        {data.lab.showFooter !== false && (
          <p className="rpt-note-line">
            <strong>Note:</strong> {data.lab.printFooter || data.footer}
          </p>
        )}

        {data.lab.showSignature !== false && data.signatures.length > 0 && (
          <div className="rpt-signatures-grid">
            {data.signatures.map((s) => (
              <div key={s.id} className="rpt-sig-col">
                {s.signatureImageUrl && (
                  <img
                    src={s.signatureImageUrl.startsWith('http') ? s.signatureImageUrl : `${getActiveApiBase()}${s.signatureImageUrl}`}
                    alt={s.doctorName}
                    className="rpt-sig-img"
                  />
                )}
                <strong>{s.doctorName}</strong>
                {s.qualifications && <span>{s.qualifications}</span>}
              </div>
            ))}
          </div>
        )}

        {data.lab.showContactInfo !== false && (data.lab.address || data.lab.phone) && (
          <div className="rpt-address-bar">
            {data.lab.address && <span>📍 {data.lab.address}</span>}
            {data.lab.address && data.lab.phone && <span> , </span>}
            {data.lab.phone && <span>📞 {data.lab.phone}</span>}
          </div>
        )}

        <div className="rpt-bottom-meta">
          <span>Printed by: {data.printedBy} at {printDateStr}</span>
          <span>1 / 1</span>
        </div>
      </div>
    </div>
  );
}
