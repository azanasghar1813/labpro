// Consultants / References (§3.7): Add, Search, table, Add/Edit modal,
// share as Percentage or Fixed per test. The original's save was blocked
// by the demo limitation; here it saves for real.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Consultant { id: number; name: string; mobile?: string | null; address?: string | null; shareType: 'Percentage' | 'Fixed' | null; shareValue: number | null; isActive: boolean }

export default function Consultants() {
  const [rows, setRows] = useState<Consultant[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<Consultant | null>(null);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [shareType, setShareType] = useState<'Percentage' | 'Fixed' | ''>('');
  const [shareValue, setShareValue] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<Consultant | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ consultants: Consultant[] }>(`/consultants?q=${encodeURIComponent(q)}`);
      setRows(d.consultants);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load consultants.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function openAdd() {
    setEditing(null); setName(''); setMobile(''); setAddress(''); setShareType(''); setShareValue(''); setIsActive(true);
    setShowAdd(true); setError(''); setToast('');
  }
  function openEdit(c: Consultant) {
    setEditing(c); setName(c.name); setMobile(c.mobile || ''); setAddress(c.address || '');
    setShareType(c.shareType || ''); setShareValue(c.shareValue === null ? '' : String(c.shareValue)); setIsActive(c.isActive);
    setShowAdd(true); setError(''); setToast('');
  }

  async function save() {
    if (!name.trim()) { setError('Consultant Name is required.'); return; }
    setBusy(true); setError('');
    try {
      const body = {
        name: name.trim(), mobile: mobile.trim() || undefined, address: address.trim() || undefined,
        shareType: shareType || undefined, shareValue: shareValue === '' ? undefined : Number(shareValue),
        isActive,
      };
      if (editing) {
        await api.put(`/consultants/${editing.id}`, body);
        setToast('Consultant updated successfully.');
      } else {
        await api.post('/consultants', body);
        setToast('Consultant added successfully.');
      }
      setShowAdd(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the consultant.');
    } finally { setBusy(false); }
  }

  async function doDelete(c: Consultant) {
    setBusy(true); setError('');
    try {
      await api.delete(`/consultants/${c.id}`);
      setToast('Consultant deleted successfully.');
      setConfirmDelete(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the consultant.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>References</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Consultant</button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by Name/Phone" aria-label="Search consultants" />
        <button type="button" className="btn-outline" onClick={() => void load()}>Search</button>
      </div>
      {loading ? <p>Loading consultants…</p> : rows.length === 0 ? <p>No consultants found.</p> : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Consultant Name</th><th>Contact</th><th>Address</th><th>Share</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((c, i) => (
              <tr key={c.id}>
                <td>{i + 1}</td><td>{c.name}</td><td>{c.mobile || '—'}</td><td>{c.address || '—'}</td>
                <td>{c.shareType ? `${c.shareType === 'Percentage' ? `${c.shareValue}%` : `Rs ${Number(c.shareValue || 0).toFixed(2)}`} (${c.shareType})` : '—'}</td>
                <td>{c.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                <td>
                  <button type="button" className="btn-outline" onClick={() => openEdit(c)}>Edit</button>{' '}
                  <button type="button" className="btn-outline" onClick={() => setConfirmDelete(c)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {showAdd && (
        <Modal title={editing ? `Edit Consultant — ${editing.name}` : 'Add Consultant'}>
          <label>Consultant Name*
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Consultant Name" />
          </label>
          <label>Mobile Number
            <input value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="0300-0000000" />
          </label>
          <label>Address
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" />
          </label>
          <label>Share Type
            <select value={shareType} onChange={(e) => setShareType(e.target.value as 'Percentage' | 'Fixed' | '')}>
              <option value="">No share</option>
              <option value="Percentage">Percentage</option>
              <option value="Fixed">Fixed</option>
            </select>
          </label>
          <label>Share
            <input type="number" min="0" step="0.01" value={shareValue} onChange={(e) => setShareValue(e.target.value)} placeholder={shareType === 'Percentage' ? '% of test net' : 'Rs per test'} />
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
        <Modal title="Delete Consultant">
          <p>Delete consultant “{confirmDelete.name}”? This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete(confirmDelete)}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
