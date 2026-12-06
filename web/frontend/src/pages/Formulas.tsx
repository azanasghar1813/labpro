// Formulas (§3.23): Collection Test combobox, parameter chips that
// insert {taid} tokens, Patient Details chips {age}/{sex}, an eGFR
// (CKD-EPI) preset, Result parameter, Round decimals, Formula textbox,
// operator buttons, "Invoke when this parameter is entered", Add
// Formula, and the list of defined formulas. Formulas really evaluate:
// when the invoke parameter is entered in Results, the derived
// parameter is computed server-side (mathjs) and stored.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { PageMessages } from './admin-common';

interface Parameter { id: number; taid: number; name: string; displayNumber: number }
interface Formula {
  id: number; formulaText: string; roundDecimals: number;
  resultSubTestId: number; resultName: string; resultTaid: number;
  invokeOnSubTestId?: number | null; invokeName?: string | null; invokeTaid?: number | null;
}

// eGFR (CKD-EPI 2021, creatinine in mg/dL) — the preset from §3.23.
// {age} and {sex} are patient chips; the creatinine parameter's {taid}
// is substituted for CREATININE below when the preset is inserted.
const EGFR_TEMPLATE =
  'IF({sex} == "female", 142 * MIN({CREAT} / 0.7, 1) ^ -0.241 * MAX({CREAT} / 0.7, 1) ^ -1.200 * 0.9938 ^ {age} * 1.012, 142 * MIN({CREAT} / 0.9, 1) ^ -0.302 * MAX({CREAT} / 0.9, 1) ^ -1.200 * 0.9938 ^ {age})';

export default function Formulas() {
  const [tests, setTests] = useState<{ id: number; name: string }[]>([]);
  const [testId, setTestId] = useState('');
  const [params, setParams] = useState<Parameter[]>([]);
  const [formulas, setFormulas] = useState<Formula[]>([]);
  const [formulaText, setFormulaText] = useState('');
  const [resultId, setResultId] = useState('');
  const [invokeId, setInvokeId] = useState('');
  const [roundDecimals, setRoundDecimals] = useState('1');
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState('');

  async function load(id: string) {
    if (!id) { setParams([]); setFormulas([]); return; }
    setLoading(true);
    try {
      const d = await api.get<{ parameters: Parameter[]; formulas: Formula[] }>(`/formulas?testId=${id}`);
      setParams(d.parameters); setFormulas(d.formulas);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load formulas.');
    } finally { setLoading(false); }
  }

  useEffect(() => {
    api.get<{ collectionTests: { id: number; name: string }[] }>('/formulas')
      .then((d) => setTests(d.collectionTests))
      .catch(() => setError('Could not load collection tests.'));
  }, []);

  function insertToken(token: string) {
    setFormulaText((t) => `${t}${token}`);
  }

  function insertEgfr() {
    // Find a creatinine parameter in this test (CBC has none — the user
    // picks the parameter; the placeholder is replaced by its {taid}).
    const creat = params.find((p) => /creat/i.test(p.name));
    if (!creat) {
      setError('This collection test has no creatinine parameter, so the eGFR preset cannot be inserted. Pick a parameter chip and type the formula yourself.');
      return;
    }
    setFormulaText(EGFR_TEMPLATE.split('{CREAT}').join(`{${creat.taid}}`));
    setError('');
  }

  async function addFormula() {
    if (!testId) { setError('Select a collection test first.'); return; }
    if (!resultId) { setError('Choose the result parameter this formula calculates.'); return; }
    if (!formulaText.trim()) { setError('Enter a formula.'); return; }
    setBusy(true); setError(''); setPreview('');
    try {
      const d = await api.post<{ message: string; id: number }>('/formulas', {
        testId: Number(testId), resultSubTestId: Number(resultId),
        formulaText: formulaText.trim(), roundDecimals: Number(roundDecimals),
        invokeOnSubTestId: invokeId ? Number(invokeId) : null,
      });
      setToast(d.message);
      setFormulaText('');
      await load(testId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the formula.');
    } finally { setBusy(false); }
  }

  async function testEvaluate() {
    if (!formulaText.trim()) { setError('Enter a formula first.'); return; }
    setError(''); setPreview('');
    try {
      const values: Record<string, number | string> = { age: 30, sex: 'male' };
      for (const p of params) values[String(p.taid)] = 1;
      const d = await api.post<{ result: number }>('/formulas/evaluate', {
        formulaText: formulaText.trim(), values, roundDecimals: Number(roundDecimals),
      });
      setPreview(`Preview with every parameter = 1, age 30, male: ${d.result}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not evaluate the formula.');
    }
  }

  async function deleteFormula(f: Formula) {
    if (!window.confirm(`Delete the formula for "${f.resultName}"?`)) return;
    setError('');
    try {
      await api.delete(`/formulas/${f.id}`);
      setToast('Formula deleted successfully.');
      await load(testId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the formula.');
    }
  }

  const ops = ['+', '-', '*', '/', '^', '(', ')', 'MIN(', 'MAX(', 'IF(', '='];

  return (
    <div>
      <h2>Test Formulas</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-bar">
        <label>Collection Test
          <select value={testId} onChange={(e) => { setTestId(e.target.value); setFormulaText(''); setResultId(''); setInvokeId(''); void load(e.target.value); }}>
            <option value="">Select a collection test</option>
            {tests.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      </div>
      {!testId ? (
        <p>Select a collection test to add or edit formulas. Calculated parameters use the same {'{taid}'} syntax as result entry.</p>
      ) : loading ? <p>Loading formulas…</p> : (
        <div className="formula-layout">
          <div className="card">
            <h3>Formula Builder</h3>
            <p className="muted small">Click a chip to insert its token into the formula.</p>
            <div className="chip-row" aria-label="Parameters">
              {params.map((p) => (
                <button key={p.id} type="button" className="chip" onClick={() => insertToken(`{${p.taid}}`)} title={`Insert {${p.taid}}`}>
                  {p.name} {'{'}{p.taid}{'}'}
                </button>
              ))}
            </div>
            <div className="chip-row" aria-label="Patient details">
              <span className="muted small">Patient Details:</span>
              <button type="button" className="chip" onClick={() => insertToken('{age}')}>Age {'{age}'}</button>
              <button type="button" className="chip" onClick={() => insertToken('{sex}')}>Sex {'{sex}'}</button>
              <button type="button" className="chip" onClick={() => insertToken("'male'")}>&apos;male&apos;</button>
              <button type="button" className="chip" onClick={() => insertToken("'female'")}>&apos;female&apos;</button>
            </div>
            <div className="filter-actions">
              <button type="button" className="btn-outline" onClick={insertEgfr}>eGFR (CKD-EPI) preset</button>
            </div>
            <div className="form-grid">
              <label>Result parameter (calculated)
                <select value={resultId} onChange={(e) => setResultId(e.target.value)}>
                  <option value="">Select a parameter</option>
                  {params.map((p) => <option key={p.id} value={p.id}>{p.name} {'{'}{p.taid}{'}'}</option>)}
                </select>
              </label>
              <label>Round decimals
                <input type="number" min={0} max={6} value={roundDecimals} onChange={(e) => setRoundDecimals(e.target.value)} />
              </label>
              <label>Invoke when this parameter is entered
                <select value={invokeId} onChange={(e) => setInvokeId(e.target.value)}>
                  <option value="">Any parameter</option>
                  {params.map((p) => <option key={p.id} value={p.id}>{p.name} {'{'}{p.taid}{'}'}</option>)}
                </select>
              </label>
            </div>
            <label>Formula
              <input value={formulaText} onChange={(e) => setFormulaText(e.target.value)} placeholder="e.g. {28593} / {28594} * 100" aria-label="Formula" />
            </label>
            <div className="chip-row" aria-label="Operators">
              {ops.map((op) => (
                <button key={op} type="button" className="chip" onClick={() => insertToken(op)}>{op}</button>
              ))}
              <button type="button" className="chip" onClick={() => setFormulaText((t) => t.slice(0, -1))}>⌫ backspace</button>
              <button type="button" className="chip" onClick={() => setFormulaText('')}>C</button>
            </div>
            <div className="form-actions">
              <button type="button" className="btn-primary" disabled={busy} onClick={() => void addFormula()}>Add Formula</button>
              <button type="button" className="btn-outline" onClick={() => void testEvaluate()}>Test Evaluate</button>
              <button type="button" className="btn-outline" onClick={() => { setFormulaText(''); setPreview(''); }}>Clear</button>
            </div>
            {preview && <p className="ok" role="status">{preview}</p>}
          </div>
          <div className="card">
            <h3>Defined Formulas</h3>
            {formulas.length === 0 ? (
              <p>No formulas yet. Add one from the builder.</p>
            ) : (
              <table className="table">
                <thead><tr><th>Result Parameter</th><th>Formula</th><th>Invoke On</th><th>Round</th><th>Action</th></tr></thead>
                <tbody>
                  {formulas.map((f) => (
                    <tr key={f.id}>
                      <td>{f.resultName} {'{'}{f.resultTaid}{'}'}</td>
                      <td><code>{f.formulaText}</code></td>
                      <td>{f.invokeName ? `${f.invokeName} {${f.invokeTaid}}` : 'Any'}</td>
                      <td>{f.roundDecimals}</td>
                      <td><button type="button" className="btn-outline" onClick={() => void deleteFormula(f)}>Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="form-actions">
              <button type="button" className="btn-primary" onClick={() => void load(testId)}>Save Formulas</button>
            </div>
            <p className="muted small">Formulas save immediately when added. When the invoke parameter is entered in Results, the derived value is computed server-side and stored with the results.</p>
          </div>
        </div>
      )}
    </div>
  );
}
