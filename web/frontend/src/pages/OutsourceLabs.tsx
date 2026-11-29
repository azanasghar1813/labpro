// Out Source Labs (§3.24): Add Out Source Lab button, table of labs,
// Add dialog with Lab Name only, Edit/Delete actions, empty state.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface OutLab { id: number; name: string; isActive: boolean }

export default function OutsourceLabs() {
  const [rows, setRows] = useState<OutLab[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<OutLab | null>(null);
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<OutLab | null>(null);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ labs: OutLab[] }>('/outsource-labs');
      setRows(d.labs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load out source labs.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  function openAdd() { setEditing(null); setName(''); setShowModal(true); setError(''); setToast(''); }
  function openEdit(l: OutLab) { setEditing(l); setName(l.name); setShowModal(true); setError(''); setToast(''); }

  async function save() {
    if (!name.trim()) { setError('Lab Name is required.'); return; }
    setBusy(true); setError('');
    try {
      if (editing) {
        await api.put(`/outsource-labs/${editing.id}`, { name: name.trim() });
        setToast('Out source lab updated successfully.');
      } else {
        await api.post('/outsource-labs', { name: name.trim() });
        setToast('Out source lab added successfully.');
      }
      setShowModal(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the out source lab.');
    } finally { setBusy(false); }
  }

  async function doDelete(l: OutLab) {
    setBusy(true); setError('');
    try {
      await api.delete(`/outsource-labs/${l.id}`);
      setToast('Out source lab deleted successfully.');
      setConfirmDelete(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the out source lab.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Out Source Labs</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Out Source Lab</button>
      </div>
      <h3>Labs</h3>
      {loading ? <p>Loading out source labs…</p> : rows.length === 0 ? (
        <p>No out source labs yet. Use the “Add Out Source Lab” button to add one.</p>
      ) : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Lab Name</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((l, i) => (
              <tr key={l.id}>
                <td>{i + 1}</td><td>{l.name}</td><td>{l.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                <td>
                  <button type="button" className="btn-outline" onClick={() => openEdit(l)}>Edit</button>{' '}
                  <button type="button" className="btn-outline" onClick={() => setConfirmDelete(l)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {showModal && (
        <Modal title={editing ? `Edit Out Source Lab — ${editing.name}` : 'Add Out Source Lab'}>
          <label>Lab Name*
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter lab name" />
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowModal(false)}>Cancel</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title="Delete Out Source Lab">
          <p>Delete out source lab “{confirmDelete.name}”? This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete(confirmDelete)}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
