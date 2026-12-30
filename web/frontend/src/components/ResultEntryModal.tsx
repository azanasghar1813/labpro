// Result-entry modal ("Edit Test Results", §3.5): patient/case header,
// Urgent toggle, Show/Hide History, History button, Print Format,
// Signature dropdown, and per-parameter fields (Result, Units, Ranges,
// Flag auto-computed from ranges, Normal Range, Critical High/Low,
// Comments, Attach Image, Verify checkbox). Single-pattern tests show a
// single result field. Save → toast "Result saved successfully."
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { computeFlag, flagLabel, rangeText, type Lookups } from '../clinical';

interface Parameter {
  id: number; name: string; units: string | null;
  ref_min: number | null; ref_max: number | null;
  min_critical: number | null; max_critical: number | null;
  display_number: number; result_value: string | null; flag: string;
  comments: string | null; attachment: string | null; verified: boolean;
}
interface CaseTestInfo {
  result_revision:number;
  id: number; case_id: number; test_id: number; is_urgent: number; status: string;
  result_value: string | null; flag: string; result_comments: string | null;
  test_name: string; pattern: string; ref_min: number | null; ref_max: number | null;
  min_critical: number | null; max_critical: number | null; ref_units: string | null;
  case_code: string; signature_id: number | null;
  full_name: string; mrn: string; age: number | null; age_unit: string | null; gender: string | null;
}
interface HistoryRow { id: number; parameter: string | null; result_value: string | null; flag: string; created_at: string; entered_by: string | null }

interface RowState { value: string; comments: string; attachment: string; attachmentName: string; verify: boolean }

export default function ResultEntryModal({
  caseTestId, lookups, onClose, onSaved,
}: {
  caseTestId: number;
  lookups: Lookups | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [info, setInfo] = useState<CaseTestInfo | null>(null);
  const [parameters, setParameters] = useState<Parameter[]>([]);
  const [rows, setRows] = useState<Record<number, RowState>>({});
  const [single, setSingle] = useState<RowState>({ value: '', comments: '', attachment: '', attachmentName: '', verify: false });
  const [urgent, setUrgent] = useState(false);
  const [signatureId, setSignatureId] = useState('');
  const [printFormat, setPrintFormat] = useState<'Standard' | 'Range Chart'>('Standard');
  const [showHistory, setShowHistory] = useState(false);
  const [showInterpretation, setShowInterpretation] = useState(false);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<{ caseTest: CaseTestInfo; parameters: Parameter[] }>(`/case-tests/${caseTestId}/parameters`)
      .then((d) => {
        setInfo(d.caseTest);
        setParameters(d.parameters);
        setUrgent(d.caseTest.is_urgent === 1);
        setSignatureId(d.caseTest.signature_id ? String(d.caseTest.signature_id) : '');
        const next: Record<number, RowState> = {};
        for (const p of d.parameters) {
          next[p.id] = {
            value: p.result_value ?? '', comments: p.comments ?? '',
            attachment: p.attachment ?? '', attachmentName: p.attachment ? 'Attached image' : '', verify: p.verified,
          };
        }
        setRows(next);
        setSingle({
          value: d.caseTest.result_value ?? '', comments: d.caseTest.result_comments ?? '',
          attachment: '', attachmentName: '', verify: false,
        });
        setLoading(false);
      })
      .catch(() => { setError('Could not load the test parameters.'); setLoading(false); });
    api
      .get<{ history: HistoryRow[] }>(`/case-tests/${caseTestId}/history`)
      .then((h) => { setHistory(h.history || []); setHistoryLoaded(true); })
      .catch(() => { /* optional */ });
  }, [caseTestId]);

  async function loadHistory() {
    if (historyLoaded) return;
    try {
      const d = await api.get<{ history: HistoryRow[] }>(`/case-tests/${caseTestId}/history`);
      setHistory(d.history);
      setHistoryLoaded(true);
    } catch {
      setError('Could not load result history.');
    }
  }

  function toggleHistory() {
    const next = !showHistory;
    setShowHistory(next);
    if (next) void loadHistory();
  }

  function onAttach(paramId: number | null, file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (paramId === null) setSingle((s) => ({ ...s, attachment: dataUrl, attachmentName: file.name }));
      else setRows((prev) => ({ ...prev, [paramId]: { ...prev[paramId], attachment: dataUrl, attachmentName: file.name } }));
    };
    reader.readAsDataURL(file);
  }

  async function save() {
    setError(''); setToast('');
    setBusy(true);
    try {
      const body: Record<string, unknown> = { revision:info?.result_revision, isUrgent: urgent, signatureId: signatureId ? Number(signatureId) : undefined };
      if (info?.pattern === 'Collection' && parameters.length > 0) {
        body.results = parameters.map((p) => ({
          subTestId: p.id,
          value: rows[p.id]?.value ?? '',
          comments: rows[p.id]?.comments ?? '',
          attachment: rows[p.id]?.attachment ?? '',
          verify: rows[p.id]?.verify ?? false,
        }));
      } else {
        body.value = single.value;
        body.comments = single.comments;
      }
      const saved = await api.post<{ message: string; revision:number }>(`/case-tests/${caseTestId}/results`, body);
      setInfo(prev=>prev ? {...prev,result_revision:saved.revision}:prev);
      setToast('Result saved successfully.');
      setHistoryLoaded(false);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the result.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="modal-backdrop"><div className="modal modal-wide"><p>Loading test…</p></div></div>
    );
  }
  if (!info) {
    return (
      <div className="modal-backdrop">
        <div className="modal modal-wide">
          {error && <p className="error">{error}</p>}
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  const isCollection = info.pattern === 'Collection' && parameters.length > 0;
  const activeSignatures = lookups?.signatures.filter((s) => s.doctor_name) ?? [];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit Test Results — ${info.test_name}`}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal rem-modal">
        <div className="rem-head">
          <div>
            <h2 className="rem-title">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
              </svg>
              {info.test_name}
            </h2>
            <p className="rem-subtitle">
              Case ID: {info.case_code} • MRN: {info.mrn} • {info.full_name}
              {info.age !== null ? ` (${info.age}${info.age_unit ?? ''}/${info.gender ?? ''})` : ''}
            </p>
          </div>
          <button type="button" className="psaved-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        {toast && <p className="toast ok" role="status">{toast}</p>}
        {error && <p className="error" role="alert">{error}</p>}

        <div className="rem-toolbar">
          <label className="checkbox-row"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent</label>
          <label className="rem-ctrl">
            <span>Print Format</span>
            <select value={printFormat} onChange={(e) => setPrintFormat(e.target.value as 'Standard' | 'Range Chart')}>
              <option value="Standard">Standard</option>
              <option value="Range Chart">Range Chart</option>
            </select>
          </label>
          <label className="rem-ctrl">
            <span>Signature</span>
            <select value={signatureId} onChange={(e) => setSignatureId(e.target.value)}>
              <option value="">Select signature</option>
              {activeSignatures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.doctor_name}{s.qualifications ? ` — ${s.qualifications}` : ''}{s.is_active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn-outline" onClick={toggleHistory}>
            {showHistory ? 'Hide History' : 'Show History'}
          </button>
        </div>

        {showHistory && (
          <div className="history-box">
            <h4>History</h4>
            {history.length === 0 ? (
              <p className="muted">No previously saved results for this test.</p>
            ) : (
              <table className="table">
                <thead><tr><th>Parameter</th><th>Result</th><th>Flag</th><th>Entered By</th><th>When</th></tr></thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td>{h.parameter ?? '—'}</td><td>{h.result_value}</td>
                      <td>{flagLabel(h.flag)}</td><td>{h.entered_by ?? '—'}</td>
                      <td>{new Date(h.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        <div className="rem-table-scroll">
          {isCollection ? (
            <table className="rem-table">
              <thead>
                <tr>
                  <th>PARAMETER</th>
                  <th>CURRENT RESULT</th>
                  <th>PREVIOUS RESULT</th>
                  <th>ABNORMAL</th>
                  <th>NORMAL RANGE</th>
                  <th>UNITS</th>
                  <th>CRITICAL HIGH / LOW</th>
                  <th>COMMENTS</th>
                  <th>ATTACH</th>
                  <th>VERIFY</th>
                </tr>
              </thead>
              <tbody>
                {parameters.map((p) => {
                  const row = rows[p.id] ?? { value: '', comments: '', attachment: '', attachmentName: '', verify: false };
                  const flag = computeFlag(row.value, p.ref_min, p.ref_max, p.min_critical, p.max_critical);
                  const isAbnormal = Boolean(flag);
                  const isCrit = flag === 'CL' || flag === 'CH';
                  const dirLabel = flag === 'L' || flag === 'CL' ? 'LOW' : flag === 'H' || flag === 'CH' ? 'HIGH' : '';
                  const prevEntry = history.find((h) => (h.parameter || '').toLowerCase() === p.name.toLowerCase());
                  const v = Number(row.value);
                  return (
                    <tr key={p.id}>
                      <td><strong>{p.name}</strong></td>
                      <td>
                        <div className="rem-result-cell">
                          <input
                            className="rem-result-input"
                            value={row.value}
                            onChange={(e) => setRows((prev) => ({ ...prev, [p.id]: { ...prev[p.id], value: e.target.value } }))}
                            placeholder="Result"
                            aria-label={`Result ${p.name}`}
                          />
                          {row.value && (
                            <button
                              type="button"
                              className="rem-clear-btn"
                              title="Clear result"
                              aria-label={`Clear ${p.name}`}
                              onClick={() => setRows((prev) => ({ ...prev, [p.id]: { ...prev[p.id], value: '' } }))}
                            >
                              🗑
                            </button>
                          )}
                          {dirLabel && <span className="rem-flag-pill">{dirLabel}</span>}
                          {isCrit && <span className="rem-flag-pill is-crit">CRITICAL</span>}
                        </div>
                        {printFormat === 'Range Chart' && Number.isFinite(v) && p.ref_min !== null && p.ref_max !== null && p.ref_max !== p.ref_min && (
                          <span className="range-chart" title={`Range ${p.ref_min} – ${p.ref_max}`}>
                            <span
                              className="range-marker"
                              style={{ left: `${Math.min(100, Math.max(0, ((v - (p.ref_min as number)) / ((p.ref_max as number) - (p.ref_min as number))) * 100))}%` }}
                            />
                          </span>
                        )}
                      </td>
                      <td><span className="muted">{prevEntry?.result_value ?? '—'}</span></td>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          className="rem-abnormal-chk"
                          checked={isAbnormal}
                          readOnly
                          aria-label={`Abnormal ${p.name}`}
                        />
                      </td>
                      <td>{rangeText(p.ref_min, p.ref_max, p.units)}</td>
                      <td>{p.units ?? '—'}</td>
                      <td>{p.max_critical ?? '—'} / {p.min_critical ?? '—'}</td>
                      <td>
                        <input
                          className="rem-comment-input"
                          value={row.comments}
                          onChange={(e) => setRows((prev) => ({ ...prev, [p.id]: { ...prev[p.id], comments: e.target.value } }))}
                          placeholder="Comments"
                          aria-label={`Comments ${p.name}`}
                        />
                      </td>
                      <td>
                        <label className="attach-label">
                          <input type="file" accept="image/*" onChange={(e) => onAttach(p.id, e.target.files?.[0])} />
                          {row.attachmentName || 'Attach'}
                        </label>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={row.verify}
                          onChange={(e) => setRows((prev) => ({ ...prev, [p.id]: { ...prev[p.id], verify: e.target.checked } }))}
                          aria-label={`Verify ${p.name}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <>
              <table className="rem-table">
                <thead>
                  <tr>
                    <th>PARAMETER</th>
                    <th>CURRENT RESULT</th>
                    <th>PREVIOUS RESULT</th>
                    <th>ABNORMAL</th>
                    <th>NORMAL RANGE</th>
                    <th>UNITS</th>
                    <th>CRITICAL HIGH / LOW</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const fl = computeFlag(single.value, info.ref_min, info.ref_max, info.min_critical, info.max_critical);
                    const isAb = Boolean(fl);
                    const isCrit = fl === 'CL' || fl === 'CH';
                    const dirLabel = fl === 'L' || fl === 'CL' ? 'LOW' : fl === 'H' || fl === 'CH' ? 'HIGH' : '';
                    const prevSingle = history[0]?.result_value ?? '—';
                    return (
                      <tr>
                        <td><strong>{info.test_name}</strong></td>
                        <td>
                          <div className="rem-result-cell">
                            <input
                              className="rem-result-input"
                              value={single.value}
                              onChange={(e) => setSingle((s) => ({ ...s, value: e.target.value }))}
                              placeholder="Result"
                              aria-label={`Result ${info.test_name}`}
                            />
                            {single.value && (
                              <button
                                type="button"
                                className="rem-clear-btn"
                                title="Clear result"
                                aria-label="Clear result"
                                onClick={() => setSingle((s) => ({ ...s, value: '' }))}
                              >
                                🗑
                              </button>
                            )}
                            {dirLabel && <span className="rem-flag-pill">{dirLabel}</span>}
                            {isCrit && <span className="rem-flag-pill is-crit">CRITICAL</span>}
                          </div>
                        </td>
                        <td><span className="muted">{prevSingle}</span></td>
                        <td style={{ textAlign: 'center' }}>
                          <input type="checkbox" className="rem-abnormal-chk" checked={isAb} readOnly aria-label="Abnormal" />
                        </td>
                        <td>{rangeText(info.ref_min, info.ref_max, info.ref_units)}</td>
                        <td>{info.ref_units ?? '—'}</td>
                        <td>{info.max_critical ?? '—'} / {info.min_critical ?? '—'}</td>
                      </tr>
                    );
                  })()}
                </tbody>
              </table>

              <div className="rem-notes-box">
                <label className="rem-notes-label" htmlFor="rem-notes-textarea">Comments / Notes / Remarks / Other Findings</label>
                <textarea
                  id="rem-notes-textarea"
                  rows={3}
                  value={single.comments}
                  onChange={(e) => setSingle((s) => ({ ...s, comments: e.target.value }))}
                  placeholder="Enter comments, notes, remarks, or other findings…"
                />
              </div>
            </>
          )}
        </div>

        {showInterpretation && (
          <div className="history-box" style={{ marginTop: 0 }}>
            <h4>Interpretation Summary</h4>
            {isCollection ? (
              (() => {
                const flagged = parameters
                  .map((p) => ({
                    p,
                    val: rows[p.id]?.value ?? '',
                    fl: computeFlag(rows[p.id]?.value ?? '', p.ref_min, p.ref_max, p.min_critical, p.max_critical),
                  }))
                  .filter((x) => x.fl);
                return flagged.length === 0 ? (
                  <p className="muted small">All entered parameters are within normal reference ranges.</p>
                ) : (
                  <ul style={{ margin: '4px 0 0 18px', fontSize: '0.84rem' }}>
                    {flagged.map(({ p, val, fl }) => (
                      <li key={p.id}>
                        <strong>{p.name}</strong>: {val} {p.units ?? ''} — <span className="flag-out">{flagLabel(fl)}</span> (Normal: {rangeText(p.ref_min, p.ref_max, p.units)})
                      </li>
                    ))}
                  </ul>
                );
              })()
            ) : (
              <p className="small">
                <strong>{info.test_name}</strong>: {single.value || '—'} {info.ref_units ?? ''}{' '}
                {(() => {
                  const fl = computeFlag(single.value, info.ref_min, info.ref_max, info.min_critical, info.max_critical);
                  return fl ? <span className="flag-out">({flagLabel(fl)})</span> : '(Normal)';
                })()}
              </p>
            )}
          </div>
        )}

        <div className="rem-footer">
          <div className="rem-footer-actions">
            <button
              type="button"
              className="rem-delete-btn"
              onClick={() => {
                if (isCollection) {
                  setRows((prev) => {
                    const cleared: Record<number, RowState> = {};
                    for (const k of Object.keys(prev)) {
                      const id = Number(k);
                      cleared[id] = { ...prev[id], value: '', comments: '' };
                    }
                    return cleared;
                  });
                } else {
                  setSingle((s) => ({ ...s, value: '', comments: '' }));
                }
              }}
            >
              🗑 Clear
            </button>
            <button
              type="button"
              className="btn-outline"
              onClick={() => setShowInterpretation((s) => !s)}
            >
              {showInterpretation ? 'Hide Interpretation' : 'View Interpretation'}
            </button>
            <span className="muted small" style={{ marginLeft: 6 }}>Status: <strong>{info.status}</strong></span>
          </div>
          <div className="rem-footer-actions">
            <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
            <button type="button" className="psaved-show-slip-btn" onClick={() => void save()} disabled={busy}>
              {busy ? 'Saving…' : 'Save Result'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
