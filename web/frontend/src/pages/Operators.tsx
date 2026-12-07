// Operators (§3.16): table Lab / Role / Name / Allow Login (toggle) /
// Actions (Edit/Delete); Add Operator modal with the 25-permission
// matrix. Passwords are never displayed and never returned by the API.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { formatPkPhone } from '../clinical';
import { Modal, PageMessages } from './admin-common';

export const PERMISSIONS = [
  'Reception', 'Result Entry', 'Verification', 'Phlebotomy', 'Inventory',
  'Expenses', 'Admin Panel', 'Lab Setting', 'Users', 'Reports', 'Test Setting',
  'Collection Point', 'Panel', 'Signature', 'Operator', 'Audit', 'Dashboard',
  'Search', 'Consultant', 'WorkList', 'Critical', 'Account Reports', 'Setting',
  'Support', 'Password',
];

interface Operator {
  id: number; name: string; designation?: string | null; contact?: string | null;
  role: string; allowLogin: boolean; permissions: string[];
}

interface FormState {
  name: string; password: string; designation: string; contact: string;
  role: string; allowLogin: boolean; permissions: string[];
}

const EMPTY_FORM: FormState = {
  name: '', password: '', designation: '', contact: '',
  role: 'RECEPTION', allowLogin: true, permissions: [],
};

export default function Operators() {
  const [operators, setOperators] = useState<Operator[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Operator | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [confirmDelete, setConfirmDelete] = useState<Operator | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ operators: Operator[] }>('/operators');
      setOperators(d.operators);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load operators.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  function openAdd() {
    setForm(EMPTY_FORM);
    setShowAdd(true);
    setError(''); setToast('');
  }

  function openEdit(op: Operator) {
    setEditing(op);
    setForm({
      name: op.name, password: '', designation: op.designation || '',
      contact: op.contact || '', role: op.role, allowLogin: op.allowLogin,
      permissions: [...op.permissions],
    });
    setError(''); setToast('');
  }

  function togglePermission(p: string) {
    setForm((f) => ({
      ...f,
      permissions: f.permissions.includes(p)
        ? f.permissions.filter((x) => x !== p)
        : [...f.permissions, p],
    }));
  }

  async function save() {
    if (!form.name.trim()) { setError('Operator Name is required.'); return; }
    if (!editing && form.password.length < 6) { setError('Password is required (at least 6 characters).'); return; }
    if (editing && form.password && form.password.length < 6) { setError('New password must be at least 6 characters.'); return; }
    setBusy(true); setError('');
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(), designation: form.designation.trim() || undefined,
        contact: form.contact.trim() || undefined, role: form.role,
        allowLogin: form.allowLogin, permissions: form.permissions,
      };
      if (form.password) body.password = form.password;
      if (editing) {
        await api.put(`/operators/${editing.id}`, body);
        setToast('Operator updated successfully.');
      } else {
        await api.post('/operators', body);
        setToast('Operator added successfully.');
      }
      setShowAdd(false); setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the operator.');
    } finally { setBusy(false); }
  }

  async function doDelete(op: Operator) {
    setBusy(true); setError('');
    try {
      await api.delete(`/operators/${op.id}`);
      setToast('Operator deleted successfully.');
      setConfirmDelete(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the operator.');
    } finally { setBusy(false); }
  }

  async function toggleLogin(op: Operator) {
    if (!window.confirm(`${op.allowLogin ? 'Disable' : 'Enable'} login access for ${op.name}?`)) return;
    setError('');
    try {
      await api.put(`/operators/${op.id}`, { allowLogin: !op.allowLogin });
      setToast(`Login ${!op.allowLogin ? 'enabled' : 'disabled'} for ${op.name}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change login status.');
    }
  }

  return (
    <div>
      <h2>Operators</h2>
      <p className="muted">Manage Lab Users</p>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Operator</button>
      </div>
      {loading ? <p>Loading operators…</p> : operators.length === 0 ? <p>No operators found.</p> : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Lab</th><th>Role</th><th>Name</th><th>Allow Login</th><th>Actions</th></tr></thead>
          <tbody>
            {operators.map((op, i) => (
              <tr key={op.id}>
                <td>{i + 1}</td>
                <td>Tayyaba Medical Centre &amp; Clinical Laboratory</td>
                <td>{op.role}</td>
                <td>{op.name}</td>
                <td>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={op.allowLogin} onChange={() => void toggleLogin(op)} />
                    {op.allowLogin ? 'Yes' : 'No'}
                  </label>
                </td>
                <td>
                  <button type="button" className="btn-outline" onClick={() => openEdit(op)}>Edit</button>{' '}
                  <button type="button" className="btn-outline" onClick={() => setConfirmDelete(op)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {(showAdd || editing) && (
        <Modal title={editing ? `Edit Operator — ${editing.name}` : 'Add Operator'}>
          <div className="form-grid">
            <label>Operator Name*
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Operator Name" />
            </label>
            <label>{editing ? 'New Password (leave blank to keep)' : 'Password*'}
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={editing ? 'Leave blank to keep current password' : 'Password'} autoComplete="new-password" />
            </label>
            <label>Designation
              <input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} placeholder="Designation" />
            </label>
            <label>Contact
              <input type="tel" inputMode="numeric" value={form.contact} onChange={(e) => setForm({ ...form, contact: formatPkPhone(e.target.value) })} placeholder="0300-0000000" maxLength={12} />
            </label>
            <label>Role
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option value="Admin">Admin</option>
                <option value="RECEPTION">RECEPTION</option>
                <option value="TECHNICIAN">TECHNICIAN</option>
                <option value="ACCOUNTANT">ACCOUNTANT</option>
              </select>
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={form.allowLogin} onChange={(e) => setForm({ ...form, allowLogin: e.target.checked })} />
              Allow Login
            </label>
          </div>
          <fieldset className="perm-fieldset">
            <legend>Permissions</legend>
            <div className="perm-grid">
              {PERMISSIONS.map((p) => (
                <label key={p} className="checkbox-row">
                  <input type="checkbox" checked={form.permissions.includes(p)} onChange={() => togglePermission(p)} />
                  {p}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => { setShowAdd(false); setEditing(null); }}>Cancel</button>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title="Delete Operator">
          <p>Delete operator “{confirmDelete.name}”? This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete(confirmDelete)}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
