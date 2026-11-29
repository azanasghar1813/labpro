// Inventory (§3.12): stock items with in/out transactions and a running
// balance per item. Low-stock (balance at/below threshold) and expiry
// (within 60 days, or expired) warnings are shown at the top and on each
// row. OUT beyond the balance is refused server-side.
import { Fragment, useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Txn { id: number; type: 'IN' | 'OUT'; quantity: number; balanceAfter: number | null; notes: string | null; recordedBy: string | null; createdAt: string }
interface Item {
  id: number; name: string; company: string | null; quantity: number; balance: number;
  lowStockThreshold: number; expireDate: string | null; lastReceived: string | null;
  code: string | null; status: string | null; lowStock: boolean; expiringSoon: boolean;
  expired: boolean; daysUntilExpiry: number | null; totalIn: number; totalOut: number;
  transactions: Txn[];
}
interface Warning { id: number; name: string; balance: number; expireDate: string | null; warnings: string[] }

export default function Inventory() {
  const [items, setItems] = useState<Item[]>([]);
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('name');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [fName, setFName] = useState('');
  const [fCompany, setFCompany] = useState('');
  const [fCode, setFCode] = useState('');
  const [fQuantity, setFQuantity] = useState('');
  const [fThreshold, setFThreshold] = useState('10');
  const [fExpire, setFExpire] = useState('');

  const [adjustItem, setAdjustItem] = useState<Item | null>(null);
  const [adjType, setAdjType] = useState<'IN' | 'OUT'>('IN');
  const [adjQty, setAdjQty] = useState('');
  const [adjNotes, setAdjNotes] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<Item | null>(null);

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (status) params.set('status', status);
      params.set('sort', sort);
      const d = await api.get<{ items: Item[] }>(`/inventory?${params.toString()}`);
      setItems(d.items);
      const w = await api.get<{ warnings: Warning[] }>('/inventory/warnings');
      setWarnings(w.warnings);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load inventory.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function openAdd() {
    setEditing(null); setFName(''); setFCompany(''); setFCode(''); setFQuantity(''); setFThreshold('10'); setFExpire('');
    setShowForm(true); setError(''); setToast('');
  }
  function openEdit(it: Item) {
    setEditing(it); setFName(it.name); setFCompany(it.company || ''); setFCode(it.code || '');
    setFQuantity(''); setFThreshold(String(it.lowStockThreshold)); setFExpire(it.expireDate ? String(it.expireDate).slice(0, 10) : '');
    setShowForm(true); setError(''); setToast('');
  }

  async function saveItem() {
    if (!fName.trim()) { setError('Inventory Name is required.'); return; }
    setBusy(true); setError('');
    try {
      if (editing) {
        await api.put(`/inventory/${editing.id}`, {
          name: fName.trim(), company: fCompany.trim() || undefined, code: fCode.trim() || undefined,
          expireDate: fExpire || undefined, lowStockThreshold: Number(fThreshold),
        });
        setToast('Inventory item updated successfully.');
      } else {
        await api.post('/inventory', {
          name: fName.trim(), company: fCompany.trim() || undefined, code: fCode.trim() || undefined,
          quantity: fQuantity ? Number(fQuantity) : 0, lowStockThreshold: Number(fThreshold),
          expireDate: fExpire || undefined,
        });
        setToast('Inventory item added successfully.');
      }
      setShowForm(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the inventory item.');
    } finally { setBusy(false); }
  }

  async function saveAdjust() {
    if (!adjustItem) return;
    if (!adjQty || Number(adjQty) <= 0) { setError('Quantity must be greater than 0.'); return; }
    setBusy(true); setError('');
    try {
      const d = await api.post<{ message: string }>(`/inventory/${adjustItem.id}/adjust`, {
        type: adjType, quantity: Number(adjQty), notes: adjNotes.trim() || undefined,
      });
      setToast(d.message);
      setAdjustItem(null); setAdjQty(''); setAdjNotes(''); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not adjust stock.');
    } finally { setBusy(false); }
  }

  async function doDelete() {
    if (!confirmDelete) return;
    setBusy(true); setError('');
    try {
      await api.delete(`/inventory/${confirmDelete.id}`);
      setToast('Inventory item deleted successfully.');
      setConfirmDelete(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the inventory item.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Inventory</h2>
      <PageMessages toast={toast} error={error} />
      {warnings.length > 0 && (
        <div className="card" role="alert">
          <h3>Stock Warnings ({warnings.length})</h3>
          <ul>
            {warnings.map((w) => (
              <li key={w.id}><strong>{w.name}</strong> — {w.warnings.join('; ')}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Inventory</button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Items" aria-label="Search items" />
        <label>Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            <option value="In Stock">In Stock</option>
            <option value="Low Stock">Low Stock</option>
            <option value="Out of Stock">Out of Stock</option>
            <option value="Expired">Expired</option>
          </select>
        </label>
        <label>Sort By
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="name">Name</option>
            <option value="expiry">Expiry Date</option>
            <option value="balance">Balance (lowest first)</option>
          </select>
        </label>
        <button type="button" className="btn-outline" onClick={() => void load()}>Refresh</button>
      </div>
      {loading ? <p>Loading inventory…</p> : items.length === 0 ? <p>No inventory items found.</p> : (
        <table className="table">
          <thead><tr><th></th><th>Sr No</th><th>Inventory Name</th><th>Expire Date</th><th>Company</th><th>Quantity</th><th>Status</th><th>In / Out</th><th>Balance</th><th>Actions</th></tr></thead>
          <tbody>
            {items.map((it, i) => (
              <Fragment key={it.id}>
                <tr>
                  <td><button type="button" className="btn-outline" onClick={() => toggle(it.id)} aria-label={`Expand ${it.name}`}>{expanded.has(it.id) ? '−' : '+'}</button></td>
                  <td>{i + 1}</td>
                  <td>{it.name}{it.lowStock && ' ⚠ Low'}{it.expired && ' ⚠ Expired'}{!it.expired && it.expiringSoon && ' ⚠ Expiring soon'}</td>
                  <td>{it.expireDate ? String(it.expireDate).slice(0, 10) : '—'}{it.daysUntilExpiry !== null && it.daysUntilExpiry <= 60 ? ` (${it.daysUntilExpiry < 0 ? `expired ${-it.daysUntilExpiry}d ago` : `${it.daysUntilExpiry}d left`})` : ''}</td>
                  <td>{it.company || '—'}</td>
                  <td>{it.quantity}</td>
                  <td>{it.status || '—'}</td>
                  <td>{it.totalIn} / {it.totalOut}</td>
                  <td><strong>{it.balance}</strong></td>
                  <td>
                    <span className="action-buttons">
                      <button type="button" className="btn-outline" onClick={() => { setAdjustItem(it); setAdjType('IN'); setAdjQty(''); setAdjNotes(''); setError(''); }}>Adjust</button>
                      <button type="button" className="btn-outline" onClick={() => openEdit(it)}>Edit</button>
                      <button type="button" className="btn-outline" onClick={() => setConfirmDelete(it)}>Delete</button>
                    </span>
                  </td>
                </tr>
                {expanded.has(it.id) && (
                  <tr className="expanded-row">
                    <td colSpan={10}>
                      <p className="muted">In {it.totalIn} / Out {it.totalOut} / Balance {it.balance} — Last Received {it.lastReceived ? String(it.lastReceived).slice(0, 10) : '—'}</p>
                      {it.transactions.length === 0 ? <p>No transactions yet.</p> : (
                        <table className="table">
                          <thead><tr><th>Type</th><th>Quantity</th><th>Balance After</th><th>Notes</th><th>Recorded By</th><th>Date</th></tr></thead>
                          <tbody>
                            {it.transactions.map((t) => (
                              <tr key={t.id}>
                                <td>{t.type}</td><td>{t.quantity}</td><td>{t.balanceAfter ?? '—'}</td>
                                <td>{t.notes || '—'}</td><td>{t.recordedBy || '—'}</td>
                                <td>{new Date(t.createdAt).toLocaleString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}

      {showForm && (
        <Modal title={editing ? `Edit Inventory — ${editing.name}` : 'Add Inventory'}>
          <label>Inventory Name*
            <input value={fName} onChange={(e) => setFName(e.target.value)} placeholder="Inventory Name" />
          </label>
          <label>Company
            <input value={fCompany} onChange={(e) => setFCompany(e.target.value)} placeholder="Company" />
          </label>
          <label>Code
            <input value={fCode} onChange={(e) => setFCode(e.target.value)} placeholder="Item code" />
          </label>
          {!editing && (
            <label>Opening Quantity
              <input type="number" min="0" step="1" value={fQuantity} onChange={(e) => setFQuantity(e.target.value)} placeholder="0" />
            </label>
          )}
          {editing && <p className="muted">Quantity changes go through Adjust (In/Out), never by editing the balance directly.</p>}
          <label>Low Stock Threshold
            <input type="number" min="0" step="1" value={fThreshold} onChange={(e) => setFThreshold(e.target.value)} placeholder="10" />
          </label>
          <label>Expire Date
            <input type="date" value={fExpire} onChange={(e) => setFExpire(e.target.value)} />
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveItem()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </Modal>
      )}
      {adjustItem && (
        <Modal title={`Adjust Stock — ${adjustItem.name} (Balance ${adjustItem.balance})`}>
          <label>Type
            <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'IN' | 'OUT')}>
              <option value="IN">IN (receive stock)</option>
              <option value="OUT">OUT (issue stock)</option>
            </select>
          </label>
          <label>Quantity*
            <input type="number" min="1" step="1" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} placeholder="Quantity" />
          </label>
          <label>Notes
            <input value={adjNotes} onChange={(e) => setAdjNotes(e.target.value)} placeholder="Notes (optional)" />
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveAdjust()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setAdjustItem(null)}>Cancel</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title="Delete Inventory Item">
          <p>Delete inventory item “{confirmDelete.name}”? Its transactions are deleted with it. This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete()}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
