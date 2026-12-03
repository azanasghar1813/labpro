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
    <div className="sr-page" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div className="sr-card">
        <div className="qs-header-row">
          <div>
            <h2 className="qs-heading" style={{ borderBottom: 'none', paddingBottom: 0, marginBottom: '0.2rem' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <ellipse cx="12" cy="5" rx="9" ry="3" />
                <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
                <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
              </svg>
              LIS — Laboratory Information System
            </h2>
            <p className="muted small" style={{ margin: 0 }}>
              Register analysers, test connections, and import CSV results directly into the Results workflow.
            </p>
          </div>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => void load()}>↻ Refresh</button>
            <button type="button" className="qs-filter-btn" onClick={openAdd}>+ Add Analyser</button>
          </div>
        </div>

        <PageMessages toast={toast} error={error} />
        {connResult && <p className="toast ok" role="status">{connResult}</p>}

        <div className="qs-table-card">
          <div className="qs-table-scroll">
            <table className="qs-table">
              <thead>
                <tr>
                  <th>SR NO</th>
                  <th>NAME</th>
                  <th>MODEL</th>
                  <th>CONNECTION</th>
                  <th>HOST / PATH</th>
                  <th>STATUS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {analysers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="qs-empty">
                      <div className="qs-empty-inner">
                        <span>{loading ? 'Loading analysers…' : 'No analysers registered yet'}</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  analysers.map((a, i) => (
                    <tr key={a.id}>
                      <td>{i + 1}</td>
                      <td><strong>{a.name}</strong></td>
                      <td>{a.model || '—'}</td>
                      <td>{a.connectionType}</td>
                      <td>{a.connectionType === 'TCP Socket' ? `${a.host || '—'}:${a.port ?? '—'}` : (a.filePath || '—')}</td>
                      <td>
                        <span className={`status-pill ${a.isActive ? 'pill-ok' : 'pill-muted'}`}>
                          {a.isActive ? 'ACTIVE' : 'INACTIVE'}
                        </span>
                      </td>
                      <td>
                        <span className="action-buttons">
                          <button type="button" className="btn-outline" disabled={busy} onClick={() => void testConnection(a)}>Test Connection</button>
                          <button type="button" className="btn-outline" onClick={() => openEdit(a)}>Edit</button>
                          <button type="button" className="btn-outline" onClick={() => setConfirmDelete(a)}>Delete</button>
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="sr-card">
        <div className="qs-header-row" style={{ marginBottom: '0.5rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#0f172a' }}>Import Results (CSV)</h3>
            <p className="muted small" style={{ margin: '0.2rem 0 0' }}>
              CSV columns: <code>case_id,test_name,parameter,value</code> — preview first; only matched rows are imported.
            </p>
          </div>
        </div>

        <div className="form-grid" style={{ marginTop: '0.5rem' }}>
          <label>Analyser
            <select value={importAnalyserId} onChange={(e) => setImportAnalyserId(e.target.value)}>
              <option value="">(none — manual file)</option>
              {analysers.filter((a) => a.isActive).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label>Result CSV File
            <input type="file" accept=".csv,text/csv" onChange={(e) => void previewFile(e.target.files?.[0])} />
          </label>
        </div>

        {preview && (
          <div style={{ marginTop: '0.75rem' }}>
            <p className="muted small" style={{ marginBottom: '0.5rem' }}>
              File <strong>“{previewFileName}”</strong>: {preview.total} row(s) — <span className="ok">{preview.matched} matched</span>, {preview.failed} skipped.
            </p>
            <div className="qs-table-card">
              <div className="qs-table-scroll">
                <table className="qs-table">
                  <thead>
                    <tr><th>CASE ID</th><th>TEST</th><th>PARAMETER</th><th>VALUE</th><th>FLAG</th><th>MATCH</th></tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r, i) => (
                      <tr key={i}>
                        <td><strong>{r.caseId}</strong></td>
                        <td>{r.testName}</td>
                        <td>{r.parameter || '—'}</td>
                        <td>{r.value}</td>
                        <td>{r.flag || '—'}</td>
                        <td>
                          <span className={`status-pill ${r.matched ? 'pill-ok' : 'pill-warn'}`}>
                            {r.matched ? 'Matched' : `Skipped — ${r.error}`}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn-primary" disabled={busy || preview.matched === 0} onClick={() => void doImport()}>
                Import {preview.matched} Matched Result{preview.matched === 1 ? '' : 's'}
              </button>
              <button type="button" className="btn-outline" onClick={() => setPreview(null)}>Discard Preview</button>
            </div>
          </div>
        )}
      </div>

      <div className="sr-card">
        <div className="qs-header-row" style={{ marginBottom: '0.65rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#0f172a' }}>Import History</h3>
          <span className="qs-count">{imports.length} import{imports.length === 1 ? '' : 's'}</span>
        </div>
        <div className="qs-table-card">
          <div className="qs-table-scroll">
            <table className="qs-table">
              <thead>
                <tr><th>DATE</th><th>ANALYSER</th><th>FILE</th><th>ROWS</th><th>IMPORTED</th><th>FAILED</th><th>IMPORTED BY</th></tr>
              </thead>
              <tbody>
                {imports.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="qs-empty">
                      <div className="qs-empty-inner"><span>No imports yet</span></div>
                    </td>
                  </tr>
                ) : (
                  imports.map((im) => (
                    <tr key={im.id}>
                      <td>{new Date(im.createdAt).toLocaleString()}</td>
                      <td>{im.analyserName || '—'}</td>
                      <td>{im.filename || '—'}</td>
                      <td>{im.rowsTotal}</td>
                      <td><span className="status-pill pill-ok">{im.rowsImported}</span></td>
                      <td>{im.rowsFailed > 0 ? <span className="status-pill pill-warn">{im.rowsFailed}</span> : 0}</td>
                      <td>{im.importedBy || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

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
