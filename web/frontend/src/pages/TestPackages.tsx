// Test Packages (§3.21): Add Package, Search, table; Add/Edit dialog
// with Package Name*, Search Code, Active AND a real test picker —
// multi-select with a per-test price and a computed package total.
// Packages appear in the booking test search and add all their tests.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Pkg { id: number; name: string; searchCode?: string | null; isActive: boolean; testCount: number; totalPrice: number }
interface CatalogTest { id: number; name: string; price: number }

export default function TestPackages() {
  const [rows, setRows] = useState<Pkg[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [searchCode, setSearchCode] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [catalog, setCatalog] = useState<CatalogTest[]>([]);
  const [testQuery, setTestQuery] = useState('');
  const [picked, setPicked] = useState<{ testId: number; name: string; price: string }[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<Pkg | null>(null);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ packages: Pkg[] }>(`/test-packages?q=${encodeURIComponent(q)}`);
      setRows(d.packages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load test packages.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadCatalog(query: string) {
    try {
      const d = await api.get<{ tests: CatalogTest[] }>(`/tests/search?q=${encodeURIComponent(query)}`);
      setCatalog(d.tests);
    } catch { setCatalog([]); }
  }

  function openAdd() {
    setEditingId(null); setName(''); setSearchCode(''); setIsActive(true);
    setPicked([]); setTestQuery(''); setCatalog([]);
    setShowModal(true); setError(''); setToast('');
  }

  async function openEdit(p: Pkg) {
    setError(''); setToast('');
    try {
      const d = await api.get<{ package: Pkg; tests: { id: number; name: string; price: number; packagePrice: number | null }[] }>(`/test-packages/${p.id}`);
      setEditingId(p.id); setName(d.package.name); setSearchCode(d.package.searchCode || '');
      setIsActive(d.package.isActive);
      setPicked(d.tests.map((t) => ({ testId: t.id, name: t.name, price: String(t.packagePrice ?? t.price) })));
      setTestQuery(''); setCatalog([]);
      setShowModal(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the package.');
    }
  }

  const total = picked.reduce((a, t) => a + (Number(t.price) || 0), 0);

  async function save() {
    if (!name.trim()) { setError('Package Name is required.'); return; }
    if (picked.length === 0) { setError('Select at least one test for the package.'); return; }
    setBusy(true); setError('');
    const body = {
      name: name.trim(), searchCode: searchCode.trim() || undefined, isActive,
      tests: picked.map((t) => ({ testId: t.testId, price: Number(t.price) || 0 })),
    };
    try {
      if (editingId) {
        await api.put(`/test-packages/${editingId}`, body);
        setToast('Package updated successfully.');
      } else {
        await api.post('/test-packages', body);
        setToast('Package saved successfully.');
      }
      setShowModal(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the package.');
    } finally { setBusy(false); }
  }

  async function doDelete(p: Pkg) {
    setBusy(true); setError('');
    try {
      await api.delete(`/test-packages/${p.id}`);
      setToast('Package deleted successfully.');
      setConfirmDelete(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the package.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Test Packages</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Package</button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search packages" />
        <button type="button" className="btn-outline" onClick={() => void load()}>Search</button>
      </div>
      {loading ? <p>Loading packages…</p> : rows.length === 0 ? <p>No records found.</p> : (
        <table className="table">
          <thead><tr><th>Package Name</th><th>Search Code</th><th>Tests</th><th>Total</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td><td>{p.searchCode || '—'}</td><td>{p.testCount}</td>
                <td>Rs {p.totalPrice}</td><td>{p.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                <td>
                  <button type="button" className="btn-outline" onClick={() => void openEdit(p)}>Edit</button>{' '}
                  <button type="button" className="btn-outline" onClick={() => setConfirmDelete(p)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showModal && (
        <Modal title={editingId ? `Edit Package — ${name}` : 'Add Package'}>
          <label>Package Name*
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Package Name" />
          </label>
          <label>Search Code
            <input value={searchCode} onChange={(e) => setSearchCode(e.target.value)} placeholder="Search Code" />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active
          </label>
          <fieldset className="perm-fieldset">
            <legend>Tests in this package</legend>
            <input
              value={testQuery}
              onChange={(e) => { setTestQuery(e.target.value); void loadCatalog(e.target.value); }}
              placeholder="Search tests to add…"
              aria-label="Search tests to add"
            />
            {testQuery.trim().length > 0 && catalog.length > 0 && (
              <div className="lookup-results">
                {catalog.filter((t) => !picked.some((p) => p.testId === t.id)).map((t) => (
                  <button
                    key={t.id} type="button" className="lookup-result"
                    onClick={() => { setPicked([...picked, { testId: t.id, name: t.name, price: String(t.price) }]); setTestQuery(''); setCatalog([]); }}
                  >
                    {t.name} — Rs {t.price}
                  </button>
                ))}
              </div>
            )}
            {picked.length === 0 ? <p className="muted">No tests picked yet. Search above and click a test to add it.</p> : (
              <table className="table">
                <thead><tr><th>Test</th><th>Price</th><th>Remove</th></tr></thead>
                <tbody>
                  {picked.map((t) => (
                    <tr key={t.testId}>
                      <td>{t.name}</td>
                      <td>
                        <input
                          type="number" min={0} step="0.01" value={t.price}
                          onChange={(e) => setPicked(picked.map((p) => (p.testId === t.testId ? { ...p, price: e.target.value } : p)))}
                          aria-label={`Price for ${t.name}`}
                        />
                      </td>
                      <td><button type="button" className="btn-outline" onClick={() => setPicked(picked.filter((p) => p.testId !== t.testId))}>Remove</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p><strong>Package total: Rs {total}</strong></p>
          </fieldset>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowModal(false)}>Cancel</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title="Delete Package">
          <p>Delete package “{confirmDelete.name}”? This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete(confirmDelete)}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
