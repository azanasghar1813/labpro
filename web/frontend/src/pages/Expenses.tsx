// Expenses (§3.11) — Phase 5 fix of the original's defect #7: Add Expense
// could never save because the Vendor dropdown was empty and unmanageable.
// Vendors are a real entity here (managed in the Vendors section below),
// and every expense links to one. Filters: From/To, Vendor, Purpose,
// Invoice. Totals shown for the filtered period.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Vendor { id: number; name: string; contact?: string | null; address?: string | null; isActive: boolean }
interface Expense { id: number; vendorId: number | null; vendor: string; purpose: string; category: string | null; invoiceNo: string | null; amount: number; date: string; recordedBy: string | null }

function today() { return new Date().toISOString().slice(0, 10); }

export default function Expenses() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [rows, setRows] = useState<Expense[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [vendorId, setVendorId] = useState('');
  const [purpose, setPurpose] = useState('');
  const [invoice, setInvoice] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Expense form
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [fVendorId, setFVendorId] = useState('');
  const [fPurpose, setFPurpose] = useState('');
  const [fCategory, setFCategory] = useState('');
  const [fInvoice, setFInvoice] = useState('');
  const [fAmount, setFAmount] = useState('');
  const [fDate, setFDate] = useState(today());
  // Vendor form
  const [showVendorForm, setShowVendorForm] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [vName, setVName] = useState('');
  const [vContact, setVContact] = useState('');
  const [vAddress, setVAddress] = useState('');
  const [vActive, setVActive] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'expense' | 'vendor'; id: number; label: string } | null>(null);

  async function loadVendors() {
    try {
      const d = await api.get<{ vendors: Vendor[] }>('/vendors');
      setVendors(d.vendors);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load vendors.');
    }
  }

  async function load() {
    setLoading(true);
    try {
      const q = new URLSearchParams({ dateFrom: from, dateTo: to });
      if (vendorId) q.set('vendorId', vendorId);
      if (purpose.trim()) q.set('purpose', purpose.trim());
      if (invoice.trim()) q.set('invoice', invoice.trim());
      const d = await api.get<{ total: number; totalAmount: number; expenses: Expense[] }>(`/expenses?${q.toString()}`);
      setRows(d.expenses); setTotal(d.total); setTotalAmount(d.totalAmount);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load expenses.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void loadVendors(); void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function openAdd() {
    setEditing(null); setFVendorId(''); setFPurpose(''); setFCategory(''); setFInvoice(''); setFAmount(''); setFDate(today());
    setShowForm(true); setError(''); setToast('');
  }
  function openEdit(e: Expense) {
    setEditing(e); setFVendorId(e.vendorId ? String(e.vendorId) : ''); setFPurpose(e.purpose);
    setFCategory(e.category || ''); setFInvoice(e.invoiceNo || ''); setFAmount(String(e.amount));
    setFDate(String(e.date).slice(0, 10)); setShowForm(true); setError(''); setToast('');
  }

  async function saveExpense() {
    if (!fVendorId) { setError('Vendor is required.'); return; }
    if (!fPurpose.trim()) { setError('Purpose is required.'); return; }
    if (!fAmount || Number(fAmount) <= 0) { setError('Amount must be greater than 0.'); return; }
    setBusy(true); setError('');
    try {
      const body = {
        vendorId: Number(fVendorId), purpose: fPurpose.trim(),
        category: fCategory.trim() || undefined, invoiceNo: fInvoice.trim() || undefined,
        amount: Number(fAmount), date: fDate,
      };
      if (editing) {
        await api.put(`/expenses/${editing.id}`, body);
        setToast('Expense updated successfully.');
      } else {
        await api.post('/expenses', body);
        setToast('Expense added successfully.');
      }
      setShowForm(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the expense.');
    } finally { setBusy(false); }
  }

  function openVendorAdd() {
    setEditingVendor(null); setVName(''); setVContact(''); setVAddress(''); setVActive(true);
    setShowVendorForm(true); setError(''); setToast('');
  }
  function openVendorEdit(v: Vendor) {
    setEditingVendor(v); setVName(v.name); setVContact(v.contact || ''); setVAddress(v.address || ''); setVActive(v.isActive);
    setShowVendorForm(true); setError(''); setToast('');
  }

  async function saveVendor() {
    if (!vName.trim()) { setError('Vendor Name is required.'); return; }
    setBusy(true); setError('');
    try {
      if (editingVendor) {
        await api.put(`/vendors/${editingVendor.id}`, { name: vName.trim(), contact: vContact.trim() || undefined, address: vAddress.trim() || undefined, isActive: vActive });
        setToast('Vendor updated successfully.');
      } else {
        await api.post('/vendors', { name: vName.trim(), contact: vContact.trim() || undefined, address: vAddress.trim() || undefined, isActive: vActive });
        setToast('Vendor added successfully.');
      }
      setShowVendorForm(false); await loadVendors();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the vendor.');
    } finally { setBusy(false); }
  }

  async function doDelete() {
    if (!confirmDelete) return;
    setBusy(true); setError('');
    try {
      if (confirmDelete.kind === 'expense') {
        await api.delete(`/expenses/${confirmDelete.id}`);
        setToast('Expense deleted successfully.');
        await load();
      } else {
        await api.delete(`/vendors/${confirmDelete.id}`);
        setToast('Vendor deleted successfully.');
        await loadVendors();
      }
      setConfirmDelete(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Expenses</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Expense</button>
        <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Vendor
          <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            <option value="">All Vendors</option>
            {vendors.filter((v) => v.isActive).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Purpose" aria-label="Filter by purpose" />
        <input value={invoice} onChange={(e) => setInvoice(e.target.value)} placeholder="Invoice No." aria-label="Filter by invoice" />
        <button type="button" className="btn-outline" onClick={() => void load()}>Search</button>
      </div>
      <p className="muted">
        {loading ? 'Loading expenses…' : `${total} record${total === 1 ? '' : 's'} — Total Rs ${totalAmount.toFixed(2)}`}
      </p>
      {rows.length === 0 && !loading ? <p>No expenses found for the selected period.</p> : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Vendor</th><th>Purpose</th><th>Category</th><th>Invoice</th><th>Amount</th><th>Date</th><th>Recorded By</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((e, i) => (
              <tr key={e.id}>
                <td>{i + 1}</td><td>{e.vendor}</td><td>{e.purpose}</td><td>{e.category || '—'}</td>
                <td>{e.invoiceNo || '—'}</td><td>Rs {Number(e.amount).toFixed(2)}</td>
                <td>{String(e.date).slice(0, 10)}</td><td>{e.recordedBy || '—'}</td>
                <td>
                  <button type="button" className="btn-outline" onClick={() => openEdit(e)}>Edit</button>{' '}
                  <button type="button" className="btn-outline" onClick={() => setConfirmDelete({ kind: 'expense', id: e.id, label: `${e.vendor} — ${e.purpose} (Rs ${Number(e.amount).toFixed(2)})` })}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>Vendors</h3>
      <p className="muted">Expenses can only be recorded against a vendor from this list — this is what the original was missing.</p>
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openVendorAdd}>Add Vendor</button>
      </div>
      {vendors.length === 0 ? <p>No vendors yet. Add one to start recording expenses.</p> : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Vendor</th><th>Contact</th><th>Address</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {vendors.map((v, i) => (
              <tr key={v.id}>
                <td>{i + 1}</td><td>{v.name}</td><td>{v.contact || '—'}</td><td>{v.address || '—'}</td>
                <td>{v.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                <td>
                  <button type="button" className="btn-outline" onClick={() => openVendorEdit(v)}>Edit</button>{' '}
                  <button type="button" className="btn-outline" onClick={() => setConfirmDelete({ kind: 'vendor', id: v.id, label: v.name })}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showForm && (
        <Modal title={editing ? 'Edit Expense' : 'Add Expense'}>
          <label>Vendor*
            <select value={fVendorId} onChange={(e) => setFVendorId(e.target.value)}>
              <option value="">Select vendor</option>
              {vendors.filter((v) => v.isActive).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
          {vendors.length === 0 && <p className="error">No vendors exist yet — add a vendor below first.</p>}
          <label>Purpose*
            <input value={fPurpose} onChange={(e) => setFPurpose(e.target.value)} placeholder="e.g. Test Stationery" />
          </label>
          <label>Category
            <input value={fCategory} onChange={(e) => setFCategory(e.target.value)} placeholder="e.g. Stationery, Utilities, Reagents" />
          </label>
          <label>Invoice No.
            <input value={fInvoice} onChange={(e) => setFInvoice(e.target.value)} placeholder="Invoice No." />
          </label>
          <label>Amount*
            <input type="number" min="0" step="0.01" value={fAmount} onChange={(e) => setFAmount(e.target.value)} placeholder="Amount (Rs)" />
          </label>
          <label>Date*
            <input type="date" value={fDate} onChange={(e) => setFDate(e.target.value)} />
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveExpense()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </Modal>
      )}
      {showVendorForm && (
        <Modal title={editingVendor ? `Edit Vendor — ${editingVendor.name}` : 'Add Vendor'}>
          <label>Vendor Name*
            <input value={vName} onChange={(e) => setVName(e.target.value)} placeholder="Vendor Name" />
          </label>
          <label>Contact
            <input value={vContact} onChange={(e) => setVContact(e.target.value)} placeholder="0300-0000000" />
          </label>
          <label>Address
            <input value={vAddress} onChange={(e) => setVAddress(e.target.value)} placeholder="Address" />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={vActive} onChange={(e) => setVActive(e.target.checked)} /> Active
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveVendor()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowVendorForm(false)}>Cancel</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title={confirmDelete.kind === 'expense' ? 'Delete Expense' : 'Delete Vendor'}>
          <p>Delete {confirmDelete.kind} “{confirmDelete.label}”? This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete()}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
