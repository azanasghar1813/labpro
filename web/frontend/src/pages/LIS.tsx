// LIS (§3.8) — DECISION: a REAL LIS module, not a "Coming Soon" page and
// not removed. Analysers are registered here (CSV File / TCP Socket /
// Serial), Test Connection really probes the analyser (TCP socket connect
// or file readability), and result import runs in two steps: upload a CSV
// (case_id,test_name,parameter,value) -> preview matched/unmatched rows ->
// import. Imported results use the same flag computation and status flow
// as manual result entry, so they appear in Results / WorkList / Critical
// / reports exactly like hand-entered results.
import { useEffect, useState } from 'react';
import { ApiError, api, uploadFile } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Analyser { id: number; name: string; model: string | null; connectionType: string; host: string | null; port: number | null; filePath: string | null; isActive: boolean }
interface PreviewRow { caseId: string; testName: string; parameter: string; value: string; matched: boolean; error: string | null; flag: string }
interface Preview { total: number; matched: number; failed: number; rows: PreviewRow[] }
interface ImportLog { id: number; analyserName: string | null; filename: string | null; rowsTotal: number; rowsImported: number; rowsFailed: number; importedBy: string | null; createdAt: string }

export default function LIS() {
  const [analysers, setAnalysers] = useState<Analyser[]>([]);
  const [imports, setImports] = useState<ImportLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connResult, setConnResult] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Analyser | null>(null);
  const [fName, setFName] = useState('');
  const [fModel, setFModel] = useState('');
  const [fType, setFType] = useState('CSV File');
  const [fHost, setFHost] = useState('');
  const [fPort, setFPort] = useState('');
  const [fPath, setFPath] = useState('');
  const [fActive, setFActive] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<Analyser | null>(null);

  const [importAnalyserId, setImportAnalyserId] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewFileName, setPreviewFileName] = useState('');

  async function load() {
    setLoading(true);
    try {
      const a = await api.get<{ analysers: Analyser[] }>('/lis/analysers');
      setAnalysers(a.analysers);
      const im = await api.get<{ imports: ImportLog[] }>('/lis/imports');
      setImports(im.imports);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load LIS data.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function openAdd() {
    setEditing(null); setFName(''); setFModel(''); setFType('CSV File'); setFHost(''); setFPort(''); setFPath(''); setFActive(true);
    setShowForm(true); setError(''); setToast(''); setConnResult('');
  }
  function openEdit(a: Analyser) {
    setEditing(a); setFName(a.name); setFModel(a.model || ''); setFType(a.connectionType);
    setFHost(a.host || ''); setFPort(a.port ? String(a.port) : ''); setFPath(a.filePath || ''); setFActive(a.isActive);
    setShowForm(true); setError(''); setToast(''); setConnResult('');
  }

  async function save() {
    if (!fName.trim()) { setError('Analyser Name is required.'); return; }
    if (fType === 'TCP Socket' && (!fHost.trim() || !fPort)) { setError('TCP Socket analysers need a Host and a Port.'); return; }
    setBusy(true); setError('');
    try {
      const body = {
        name: fName.trim(), model: fModel.trim() || undefined, connectionType: fType,
        host: fHost.trim() || undefined, port: fPort ? Number(fPort) : undefined,
        filePath: fPath.trim() || undefined, isActive: fActive,
      };
      if (editing) {
        await api.put(`/lis/analysers/${editing.id}`, body);
        setToast('Analyser updated successfully.');
      } else {
        await api.post('/lis/analysers', body);
        setToast('Analyser added successfully.');
      }
      setShowForm(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the analyser.');
    } finally { setBusy(false); }
  }

  async function doDelete() {
    if (!confirmDelete) return;
    setBusy(true); setError('');
    try {
      await api.delete(`/lis/analysers/${confirmDelete.id}`);
      setToast('Analyser deleted successfully.');
      setConfirmDelete(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the analyser.');
    } finally { setBusy(false); }
  }

  async function testConnection(a: Analyser) {
    setBusy(true); setError(''); setConnResult('');
    try {
      const d = await api.post<{ connected: boolean; message: string }>(`/lis/analysers/${a.id}/test-connection`, {});
      setConnResult(`${a.name}: ${d.message}`);
      setToast(d.connected ? 'Connection test succeeded.' : '');
      if (!d.connected) setError(d.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Connection test failed.');
    } finally { setBusy(false); }
  }

  async function previewFile(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError(''); setPreview(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const d = await uploadFile<Preview>('/lis/import-preview', fd);
      setPreview(d);
      setPreviewFileName(file.name);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not preview the CSV file.');
    } finally { setBusy(false); }
  }

  async function doImport() {
    if (!preview) return;
    setBusy(true); setError('');
    try {
      const d = await api.post<{ message: string; imported: number; failed: number; errors: string[] }>('/lis/import', {
        analyserId: importAnalyserId ? Number(importAnalyserId) : undefined,
        filename: previewFileName,
        rows: preview.rows,
      });
      setToast(d.message);
      if (d.errors.length > 0) setError(`Skipped rows: ${d.errors.join(' | ')}`);
      setPreview(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Import failed.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>LIS — Laboratory Information System</h2>
      <PageMessages toast={toast} error={error} />
      {connResult && <p className="toast ok" role="status">{connResult}</p>}
      <p className="muted">
        Analysers send results into the lab. Register an analyser, test its connection, then import its
        result CSV. Imported results enter the same Results flow as hand-entered ones.
      </p>

      <h3>Analysers</h3>
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Analyser</button>
      </div>
      {loading ? <p>Loading analysers…</p> : analysers.length === 0 ? <p>No analysers registered yet.</p> : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Name</th><th>Model</th><th>Connection</th><th>Host / Path</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {analysers.map((a, i) => (
              <tr key={a.id}>
                <td>{i + 1}</td><td>{a.name}</td><td>{a.model || '—'}</td><td>{a.connectionType}</td>
                <td>{a.connectionType === 'TCP Socket' ? `${a.host || '—'}:${a.port ?? '—'}` : (a.filePath || '—')}</td>
                <td>{a.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                <td>
                  <span className="action-buttons">
                    <button type="button" className="btn-outline" disabled={busy} onClick={() => void testConnection(a)}>Test Connection</button>
                    <button type="button" className="btn-outline" onClick={() => openEdit(a)}>Edit</button>
                    <button type="button" className="btn-outline" onClick={() => setConfirmDelete(a)}>Delete</button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>Import Results (CSV)</h3>
      <p className="muted">
        CSV columns: <code>case_id,test_name,parameter,value</code> — one row per result.
        For Single-pattern tests the parameter column may be empty. Preview first: only matched rows are imported.
      </p>
      <div className="filter-actions">
        <label>Analyser
          <select value={importAnalyserId} onChange={(e) => setImportAnalyserId(e.target.value)}>
            <option value="">(none — manual file)</option>
            {analysers.filter((a) => a.isActive).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label>Result CSV file
          <input type="file" accept=".csv,text/csv" onChange={(e) => void previewFile(e.target.files?.[0])} />
        </label>
      </div>
      {preview && (
        <>
          <p className="muted">
            File “{previewFileName}”: {preview.total} row(s) — {preview.matched} matched, {preview.failed} will be skipped.
          </p>
          <table className="table">
            <thead><tr><th>Case ID</th><th>Test</th><th>Parameter</th><th>Value</th><th>Flag</th><th>Match</th></tr></thead>
            <tbody>
              {preview.rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.caseId}</td><td>{r.testName}</td><td>{r.parameter || '—'}</td><td>{r.value}</td>
                  <td>{r.flag || '—'}</td><td>{r.matched ? 'Matched' : `No — ${r.error}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy || preview.matched === 0} onClick={() => void doImport()}>
              Import {preview.matched} Matched Result{preview.matched === 1 ? '' : 's'}
            </button>
            <button type="button" className="btn-outline" onClick={() => setPreview(null)}>Discard Preview</button>
          </div>
        </>
      )}

      <h3>Import History</h3>
      {imports.length === 0 ? <p>No imports yet.</p> : (
        <table className="table">
          <thead><tr><th>Date</th><th>Analyser</th><th>File</th><th>Rows</th><th>Imported</th><th>Failed</th><th>Imported By</th></tr></thead>
          <tbody>
            {imports.map((im) => (
              <tr key={im.id}>
                <td>{new Date(im.createdAt).toLocaleString()}</td><td>{im.analyserName || '—'}</td>
                <td>{im.filename || '—'}</td><td>{im.rowsTotal}</td><td>{im.rowsImported}</td>
                <td>{im.rowsFailed}</td><td>{im.importedBy || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showForm && (
        <Modal title={editing ? `Edit Analyser — ${editing.name}` : 'Add Analyser'}>
          <label>Analyser Name*
            <input value={fName} onChange={(e) => setFName(e.target.value)} placeholder="e.g. Sysmex XN-1000" />
          </label>
          <label>Model
            <input value={fModel} onChange={(e) => setFModel(e.target.value)} placeholder="Model" />
          </label>
          <label>Connection Type
            <select value={fType} onChange={(e) => setFType(e.target.value)}>
              <option value="CSV File">CSV File</option>
              <option value="TCP Socket">TCP Socket</option>
              <option value="Serial">Serial</option>
            </select>
          </label>
          {fType === 'TCP Socket' && (
            <>
              <label>Host*
                <input value={fHost} onChange={(e) => setFHost(e.target.value)} placeholder="e.g. 192.168.1.50" />
              </label>
              <label>Port*
                <input type="number" min="1" max="65535" value={fPort} onChange={(e) => setFPort(e.target.value)} placeholder="e.g. 5000" />
              </label>
            </>
          )}
          {fType === 'CSV File' && (
            <label>Result File Path (on this server, optional)
              <input value={fPath} onChange={(e) => setFPath(e.target.value)} placeholder="/path/to/results.csv" />
            </label>
          )}
          {fType === 'Serial' && (
            <p className="muted">Serial analysers cannot be reached from this server (no serial port is available here). Use CSV File import for this analyser.</p>
          )}
          <label className="checkbox-row">
            <input type="checkbox" checked={fActive} onChange={(e) => setFActive(e.target.checked)} /> Active
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title="Delete Analyser">
          <p>Delete analyser “{confirmDelete.name}”? Its import history is kept. This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete()}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
