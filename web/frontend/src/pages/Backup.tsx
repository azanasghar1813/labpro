// Backup / Restore (Phase 5 — the original had no backup screen).
// Backup downloads a real mysqldump (.sql) of this lab's database.
// Restore uploads a .sql file: it is validated first (known tables only,
// dangerous statements rejected) and only applied after explicit
// confirmation. The audit log below records every backup/restore.
import { useEffect, useState } from 'react';
import { ApiError, api, downloadFile, uploadFile } from '../api';
import { Modal, PageMessages } from './admin-common';

interface AuditEntry { id: number; action: string; entity: string | null; entityId: number | null; details: string | null; operator: string | null; createdAt: string }

export default function Backup() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);

  async function loadAudit() {
    setLoading(true);
    try {
      const d = await api.get<{ entries: AuditEntry[] }>('/audit-log');
      setEntries(d.entries);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the audit log.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void loadAudit(); }, []);

  async function doBackup() {
    setBusy(true); setError(''); setToast('');
    try {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      await downloadFile('/backup/download', `tayyahlab-backup-${stamp}.sql`);
      setToast('Backup downloaded successfully.');
      await loadAudit();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Backup failed.');
    } finally { setBusy(false); }
  }

  async function doRestore() {
    if (!restoreFile) return;
    setBusy(true); setError(''); setToast('');
    try {
      const fd = new FormData();
      fd.append('file', restoreFile);
      fd.append('confirm', 'true');
      // uploadFile expects a JSON response, which the restore endpoint returns.
      const d = await uploadFile<{ message: string }>('/backup/restore', fd);
      setToast(d.message);
      setShowConfirm(false); setRestoreFile(null);
      await loadAudit();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Restore failed.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Backup / Restore</h2>
      <PageMessages toast={toast} error={error} />
      <div className="card form-section">
        <h3>Backup</h3>
        <p className="muted">
          Download a full backup of the lab database as a .sql file (real mysqldump).
          Keep it somewhere safe — it is the only way to recover the data after a deletion.
        </p>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void doBackup()}>
          {busy ? 'Working…' : 'Download Backup (.sql)'}
        </button>
      </div>

      <div className="card form-section">
        <h3>Restore</h3>
        <p className="muted">
          Restore replaces the current database with the contents of the uploaded .sql file.
          The file is validated first (only TayyahLab Pro tables; DROP DATABASE, GRANT and
          similar statements are rejected). This cannot be undone — make a backup first.
        </p>
        <label>Backup file (.sql)
          <input type="file" accept=".sql" onChange={(e) => { setRestoreFile(e.target.files?.[0] || null); setError(''); }} />
        </label>
        <div className="form-actions">
          <button type="button" className="btn-outline" disabled={busy || !restoreFile} onClick={() => setShowConfirm(true)}>
            Restore from {restoreFile ? `“${restoreFile.name}”` : 'file'}
          </button>
        </div>
      </div>

      <h3>Audit Log (latest 100)</h3>
      {loading ? <p>Loading audit log…</p> : entries.length === 0 ? <p>No audit entries yet.</p> : (
        <table className="table">
          <thead><tr><th>Date</th><th>Action</th><th>Entity</th><th>Details</th><th>Operator</th></tr></thead>
          <tbody>
            {entries.map((a) => (
              <tr key={a.id}>
                <td>{new Date(a.createdAt).toLocaleString()}</td><td>{a.action}</td>
                <td>{a.entity || '—'}{a.entityId ? ` #${a.entityId}` : ''}</td>
                <td>{a.details || '—'}</td><td>{a.operator || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showConfirm && restoreFile && (
        <Modal title="Confirm Restore">
          <p>
            Restore the database from “{restoreFile.name}” ({(restoreFile.size / 1024).toFixed(1)} KB)?
            <strong> This replaces ALL current data.</strong> Make sure you have a backup of the
            current database first.
          </p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doRestore()}>
              {busy ? 'Restoring…' : 'Yes, Restore Now'}
            </button>
            <button type="button" className="btn-outline" onClick={() => setShowConfirm(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
