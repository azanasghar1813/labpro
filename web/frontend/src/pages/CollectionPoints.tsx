// Collection Points (§3.13): Add, Search, table, Add/Edit modal,
// Active flag per point.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { formatPkPhone } from '../clinical';
import { Modal, PageMessages } from './admin-common';

interface CollectionPoint { id: number; name: string; contact?: string | null; address?: string | null; isActive: boolean }

export default function CollectionPoints() {
  const [rows, setRows] = useState<CollectionPoint[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<CollectionPoint | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [address, setAddress] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<CollectionPoint | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ collectionPoints: CollectionPoint[] }>(`/collection-points?q=${encodeURIComponent(q)}`);
      setRows(d.collectionPoints);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load collection points.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function openAdd() {
    setEditing(null); setName(''); setContact(''); setAddress(''); setIsActive(true);
    setShowAdd(true); setError(''); setToast('');
  }
  function openEdit(cp: CollectionPoint) {
    setEditing(cp); setName(cp.name); setContact(cp.contact || ''); setAddress(cp.address || ''); setIsActive(cp.isActive);
    setShowAdd(true); setError(''); setToast('');
  }

  async function save() {
    if (!name.trim()) { setError('Collection Point Name is required.'); return; }
    setBusy(true); setError('');
    try {
      if (editing) {
        await api.put(`/collection-points/${editing.id}`, { name: name.trim(), contact: contact.trim() || undefined, address: address.trim() || undefined, isActive });
        setToast('Collection point updated successfully.');
      } else {
        await api.post('/collection-points', { name: name.trim(), contact: contact.trim() || undefined, address: address.trim() || undefined, isActive });
        setToast('Collection point added successfully.');
      }
      setShowAdd(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the collection point.');
    } finally { setBusy(false); }
  }

  async function doDelete(cp: CollectionPoint) {
    setBusy(true); setError('');
    try {
      await api.delete(`/collection-points/${cp.id}`);
      setToast('Collection point deleted successfully.');
      setConfirmDelete(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the collection point.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Collection Points</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Collection Point</button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search collection points" />
        <button type="button" className="btn-outline" onClick={() => void load()}>Search</button>
      </div>
      {loading ? <p>Loading collection points…</p> : rows.length === 0 ? <p>No collection points found.</p> : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Collection Point</th><th>Contact</th><th>Address</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((cp, i) => (
              <tr key={cp.id}>
                <td>{i + 1}</td><td>{cp.name}</td><td>{cp.contact || '—'}</td><td>{cp.address || '—'}</td>
                <td>{cp.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                <td>
                  <button type="button" className="btn-outline" onClick={() => openEdit(cp)}>Edit</button>{' '}
                  <button type="button" className="btn-outline" onClick={() => setConfirmDelete(cp)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {showAdd && (
        <Modal title={editing ? `Edit Collection Point — ${editing.name}` : 'Add Collection Point'}>
          <label>Collection Point Name*
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Collection Point Name" />
          </label>
          <label>Contact
            <input type="tel" inputMode="numeric" value={contact} onChange={(e) => setContact(formatPkPhone(e.target.value))} placeholder="0300-0000000" maxLength={12} />
          </label>
          <label>Address
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowAdd(false)}>Cancel</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title="Delete Collection Point">
          <p>Delete collection point “{confirmDelete.name}”? This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete(confirmDelete)}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
