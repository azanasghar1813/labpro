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
      const body: Record<string, unknown> = { isUrgent: urgent, signatureId: signatureId ? Number(signatureId) : undefined };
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
      await api.post<{ message: string }>(`/case-tests/${caseTestId}/results`, body);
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
    <div className="modal-backdrop" role="dialog" aria-label="Edit Test Results">
      <div className="modal modal-wide">
        <h2>Edit Test Results</h2>
        <p className="muted">
          {info.full_name} — Case {info.case_code} — MRN {info.mrn}
          {info.age !== null ? ` — ${info.age}${info.age_unit ?? ''}/${info.gender ?? ''}` : ''} — {info.test_name}
        </p>
        {toast && <p className="toast ok" role="status">{toast}</p>}
        {error && <p className="error" role="alert">{error}</p>}

        <div className="form-grid">
          <label className="checkbox-row"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent</label>
          <label>Print Format
            <select value={printFormat} onChange={(e) => setPrintFormat(e.target.value as 'Standard' | 'Range Chart')}>
              <option value="Standard">Standard</option>
              <option value="Range Chart">Range Chart</option>
            </select>
          </label>
          <label>Signature
            <select value={signatureId} onChange={(e) => setSignatureId(e.target.value)}>
              <option value="">Select signature</option>
              {activeSignatures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.doctor_name}{s.qualifications ? ` — ${s.qualifications}` : ''}{s.is_active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
          </label>
          <span className="inline-row">
            <button type="button" className="btn-outline" onClick={toggleHistory}>
              {showHistory ? 'Hide History' : 'Show History'}
            </button>
            <button type="button" className="btn-outline" onClick={() => { setShowHistory(true); void loadHistory(); }}>History</button>
          </span>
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

        {info.pattern === 'Collection' && parameters.length === 0 && (
          <p className="muted small" style={{ marginBottom: '0.5rem' }}>
            No sub-test parameters are configured for this test yet (you can add parameters in <strong>Setting → Test Setting</strong>). Enter a summary result below to save and mark this test ready:
          </p>
        )}
        {isCollection ? (
          <table className="table result-table">
            <thead>
              <tr><th>Parameter</th><th>Result</th><th>Units</th><th>Ranges</th><th>Flag</th><th>Normal Range</th><th>Critical High / Low</th><th>Comments</th><th>Attach Image</th><th>Verify</th></tr>
            </thead>
            <tbody>
              {parameters.map((p) => {
                const row = rows[p.id] ?? { value: '', comments: '', attachment: '', attachmentName: '', verify: false };
                const flag = computeFlag(row.value, p.ref_min, p.ref_max, p.min_critical, p.max_critical);
                const v = Number(row.value);
                return (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>
                      <input className="result-input" value={row.value} onChange={(e) => setRows((prev) => ({ ...prev, [p.id]: { ...prev[p.id], value: e.target.value } }))} placeholder="Result" aria-label={`Result ${p.name}`} />
                      {printFormat === 'Range Chart' && Number.isFinite(v) && p.ref_min !== null && p.ref_max !== null && p.ref_max !== p.ref_min && (
                        <span className="range-chart" title={`Range ${p.ref_min} – ${p.ref_max}`}>
                          <span
                            className="range-marker"
                            style={{ left: `${Math.min(100, Math.max(0, ((v - (p.ref_min as number)) / ((p.ref_max as number) - (p.ref_min as number))) * 100))}%` }}
                          />
                        </span>
                      )}
                    </td>
                    <td>{p.units ?? '—'}</td>
                    <td>{rangeText(p.ref_min, p.ref_max, p.units)}</td>
                    <td className={flag ? 'flag-out' : ''}>{flag ? flagLabel(flag) : 'NORMAL'}</td>
                    <td>{rangeText(p.ref_min, p.ref_max, p.units)}</td>
                    <td>{p.max_critical ?? '—'} / {p.min_critical ?? '—'}</td>
                    <td><input value={row.comments} onChange={(e) => setRows((prev) => ({ ...prev, [p.id]: { ...prev[p.id], comments: e.target.value } }))} placeholder="Comments" aria-label={`Comments ${p.name}`} /></td>
                    <td>
                      <label className="attach-label">
                        <input type="file" accept="image/*" onChange={(e) => onAttach(p.id, e.target.files?.[0])} />
                        {row.attachmentName || 'Choose file'}
                      </label>
                    </td>
                    <td><input type="checkbox" checked={row.verify} onChange={(e) => setRows((prev) => ({ ...prev, [p.id]: { ...prev[p.id], verify: e.target.checked } }))} aria-label={`Verify ${p.name}`} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="form-grid">
            <label>Result<input value={single.value} onChange={(e) => setSingle((s) => ({ ...s, value: e.target.value }))} placeholder="Result" /></label>
            <label>Units<input value={info.ref_units ?? '—'} readOnly /></label>
            <label>Normal Range<input value={rangeText(info.ref_min, info.ref_max, info.ref_units)} readOnly /></label>
            <label>Flag
              <input value={flagLabel(computeFlag(single.value, info.ref_min, info.ref_max, info.min_critical, info.max_critical))} readOnly />
            </label>
            <label>Critical High / Low<input value={`${info.max_critical ?? '—'} / ${info.min_critical ?? '—'}`} readOnly /></label>
            <label>Comments<input value={single.comments} onChange={(e) => setSingle((s) => ({ ...s, comments: e.target.value }))} placeholder="Comments" /></label>
          </div>
        )}

        <p className="muted small">Test status: {info.status}</p>
        <div className="form-actions">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save Result'}</button>
        </div>
      </div>
    </div>
  );
}
