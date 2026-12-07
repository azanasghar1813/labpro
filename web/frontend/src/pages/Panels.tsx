// Panels (§3.18): Assign Panel + Add Panel; table with Cash Panel /
// Active; Add/Edit modal. Assign Panel makes a panel the lab's default
// for new bookings.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { formatPkPhone } from '../clinical';
import { Modal, PageMessages } from './admin-common';

interface Panel {
  id: number; name: string; contact?: string | null; address?: string | null;
  email?: string | null; print_rates?: string | null; isCashPanel: boolean; isActive: boolean;
}

export default function Panels() {
  const [rows, setRows] = useState<Panel[]>([]);
  const [defaultPanelId, setDefaultPanelId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Panel | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [printRates, setPrintRates] = useState('Nothing');
  const [isCashPanel, setIsCashPanel] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ panels: Panel[]; defaultPanelId: number | null }>('/panels');
      setRows(d.panels); setDefaultPanelId(d.defaultPanelId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load panels.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  function openAdd() {
    setEditing(null); setName(''); setContact(''); setAddress(''); setEmail('');
    setPrintRates('Nothing'); setIsCashPanel(false); setIsActive(true);
    setShowAdd(true); setError(''); setToast('');
  }
  function openEdit(p: Panel) {
    setEditing(p); setName(p.name); setContact(p.contact || ''); setAddress(p.address || '');
    setEmail(p.email || ''); setPrintRates(p.print_rates || 'Nothing');
    setIsCashPanel(p.isCashPanel); setIsActive(p.isActive);
    setShowAdd(true); setError(''); setToast('');
  }

  async function save() {
    if (!name.trim()) { setError('Panel Name is required.'); return; }
    setBusy(true); setError('');
    const body = { name: name.trim(), contact: contact.trim() || undefined, address: address.trim() || undefined, email: email.trim() || undefined, printRates, isCashPanel, isActive };
    try {
      if (editing) {
        await api.put(`/panels/${editing.id}`, body);
        setToast('Panel updated successfully.');
      } else {
        await api.post('/panels', body);
        setToast('Panel added successfully.');
      }
      setShowAdd(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the panel.');
    } finally { setBusy(false); }
  }

  async function assign(p: Panel) {
    setError('');
    try {
      const d = await api.put<{ message: string; defaultPanelId: number }>(`/panels/${p.id}/assign`, {});
      setToast(d.message);
      setDefaultPanelId(d.defaultPanelId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not assign the panel.');
    }
  }

  async function doDelete(p: Panel) {
    setBusy(true); setError('');
    try {
      await api.delete(`/panels/${p.id}`);
      setToast('Panel deleted successfully.');
      setConfirmDelete(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the panel.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Panels</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Panel</button>
        <span className="muted small">
          {defaultPanelId ? `Default panel for new bookings: ${rows.find((r) => r.id === defaultPanelId)?.name ?? ''}` : 'No default panel assigned yet.'}
        </span>
      </div>
      {loading ? <p>Loading panels…</p> : rows.length === 0 ? <p>No panels found.</p> : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Panel Name</th><th>Contact</th><th>Address</th><th>Email</th><th>Print Rates</th><th>Cash Panel</th><th>Active</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id}>
                <td>{i + 1}</td><td>{p.name}{p.id === defaultPanelId ? ' (Default)' : ''}</td>
                <td>{p.contact || '—'}</td><td>{p.address || '—'}</td><td>{p.email || '—'}</td>
                <td>{p.print_rates || '—'}</td><td>{p.isCashPanel ? 'Yes' : 'No'}</td>
                <td>{p.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                <td>
                  <button type="button" className="btn-outline" onClick={() => openEdit(p)}>Edit</button>{' '}
                  <button type="button" className="btn-outline" disabled={p.id === defaultPanelId} onClick={() => void assign(p)}>Assign Panel</button>{' '}
                  <button type="button" className="btn-outline" onClick={() => setConfirmDelete(p)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {showAdd && (
        <Modal title={editing ? `Edit Panel — ${editing.name}` : 'Add Panel'}>
          <div className="form-grid">
            <label>Panel Name*
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Panel Name" />
            </label>
            <label>Contact
              <input type="tel" inputMode="numeric" value={contact} onChange={(e) => setContact(formatPkPhone(e.target.value))} placeholder="0300-0000000" maxLength={12} />
            </label>
            <label>Address
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" />
            </label>
            <label>Email
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
            </label>
            <label>Print Rates
              <select value={printRates} onChange={(e) => setPrintRates(e.target.value)}>
                <option value="Nothing">Nothing</option>
                <option value="Rates">Rates</option>
                <option value="Discount">Discount</option>
              </select>
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={isCashPanel} onChange={(e) => setIsCashPanel(e.target.checked)} /> Cash Panel
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active
            </label>
          </div>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowAdd(false)}>Cancel</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title="Delete Panel">
          <p>Delete panel “{confirmDelete.name}”? Its rate list is deleted with it. This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete(confirmDelete)}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
