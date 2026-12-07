// Consultants / References (/consultants): modern Consultants list matching
// the reference UI — Print/Export, + Add Consultant, live search, Columns menu,
// sortable blue-header table with status pills & icon actions, pagination, and
// Add/Edit/Delete modals.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { formatPkPhone } from '../clinical';
import { Modal, PageMessages } from './admin-common';

interface Consultant {
  id: number;
  name: string;
  mobile?: string | null;
  address?: string | null;
  shareType: 'Percentage' | 'Fixed' | null;
  shareValue: number | null;
  isActive: boolean;
}

type ColKey = 'name' | 'mobile' | 'address' | 'shareType' | 'shareValue' | 'status' | 'actions';

const COLUMN_DEFS: { key: ColKey; label: string; defaultOn: boolean; sortable?: boolean }[] = [
  { key: 'name', label: 'Dr Name', defaultOn: true, sortable: true },
  { key: 'mobile', label: 'Contact', defaultOn: true, sortable: true },
  { key: 'address', label: 'Address', defaultOn: true, sortable: true },
  { key: 'shareType', label: 'Share Type', defaultOn: true, sortable: true },
  { key: 'shareValue', label: 'Share', defaultOn: true, sortable: true },
  { key: 'status', label: 'Status', defaultOn: true, sortable: true },
  { key: 'actions', label: 'Actions', defaultOn: true, sortable: false },
];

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

  const [showCols, setShowCols] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>(() => {
    const init = {} as Record<ColKey, boolean>;
    for (const col of COLUMN_DEFS) init[col.key] = col.defaultOn;
    return init;
  });
  const [sortKey, setSortKey] = useState<ColKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const colsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (colsRef.current && !colsRef.current.contains(e.target as Node)) {
        setShowCols(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ consultants: Consultant[] }>('/consultants');
      setRows(d.consultants);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load consultants.');
    } finally {
      setLoading(false);
    }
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
      setShowAdd(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the consultant.');
    } finally {
      setBusy(false);
    }
  }

  async function doDelete(c: Consultant) {
    setBusy(true); setError('');
    try {
      await api.delete(`/consultants/${c.id}`);
      setToast('Consultant deleted successfully.');
      setConfirmDelete(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the consultant.');
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((c) =>
      c.name.toLowerCase().includes(term)
      || (c.mobile || '').toLowerCase().includes(term)
      || (c.address || '').toLowerCase().includes(term),
    );
  }, [rows, q]);

  const toggleCol = (key: ColKey) => {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSort = (key: ColKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
  };

  const sorted = useMemo(() => {
    const arr = [...filtered];
    const dir = sortDir === 'asc' ? 1 : -1;
    const val = (c: Consultant, key: ColKey): string | number => {
      switch (key) {
        case 'name': return c.name || '';
        case 'mobile': return c.mobile || '';
        case 'address': return c.address || '';
        case 'shareType': return c.shareType || '';
        case 'shareValue': return Number(c.shareValue) || 0;
        case 'status': return c.isActive ? 1 : 0;
        default: return '';
      }
    };
    arr.sort((a, b) => {
      const va = val(a, sortKey);
      const vb = val(b, sortKey);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb)) * dir;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pages);
  const paged = useMemo(
    () => sorted.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sorted, safePage, pageSize],
  );
  const from = sorted.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(sorted.length, safePage * pageSize);
  const activeCols = COLUMN_DEFS.filter((c) => visibleCols[c.key]);

  return (
    <div className="sr-page">
      <div className="sr-card">
        <div className="qs-header-row">
          <h2 className="qs-heading" style={{ borderBottom: 'none', paddingBottom: 0, marginBottom: 0 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
            </svg>
            Consultants
          </h2>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => window.print()}>
              Print / PDF
            </button>
            <button type="button" className="qs-filter-btn" onClick={openAdd}>
              + Add Consultant
            </button>
          </div>
        </div>

        <PageMessages toast={toast} error={error} />

        <div className="qs-toolbar">
          <div className="qs-toolbar-left">
            <input
              type="search"
              className="qs-input"
              value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
              placeholder="Search..."
              aria-label="Search consultants"
            />
            <span className="qs-count">
              {loading ? 'Loading…' : `${from}-${to} of ${sorted.length}`}
            </span>
          </div>

          <div className="qs-cols-wrap" ref={colsRef}>
            <button
              type="button"
              className="btn-outline"
              onClick={() => setShowCols((s) => !s)}
            >
              Columns ⌄
            </button>
            {showCols && (
              <div className="qs-cols-menu sr-cols-menu">
                <div className="qs-cols-title">SHOW/HIDE COLUMNS</div>
                <div className="qs-cols-list">
                  {COLUMN_DEFS.map((col) => (
                    <label key={col.key} className="qs-col-item">
                      <input
                        type="checkbox"
                        checked={visibleCols[col.key]}
                        onChange={() => toggleCol(col.key)}
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="qs-table-card">
          <div className="qs-table-scroll">
            <table className="qs-table">
              <thead>
                <tr>
                  {activeCols.map((col) => (
                    <th key={col.key}>
                      {col.sortable ? (
                        <button
                          type="button"
                          className="qs-th-sort"
                          onClick={() => toggleSort(col.key)}
                        >
                          <span>{col.label}</span>
                          <span className="qs-sort-arrows">
                            {sortKey === col.key ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                          </span>
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(1, activeCols.length)} className="qs-empty">
                      <div className="qs-empty-inner">
                        <span>{loading ? 'Loading consultants…' : 'No consultants found'}</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paged.map((c) => (
                    <tr key={c.id}>
                      {visibleCols.name && <td><strong>{c.name}</strong></td>}
                      {visibleCols.mobile && <td>{c.mobile || '—'}</td>}
                      {visibleCols.address && <td>{c.address || '—'}</td>}
                      {visibleCols.shareType && <td>{c.shareType || '—'}</td>}
                      {visibleCols.shareValue && (
                        <td>
                          {c.shareType
                            ? (c.shareType === 'Percentage' ? `${c.shareValue ?? 0}%` : `Rs ${Number(c.shareValue || 0).toFixed(2)}`)
                            : '0%'}
                        </td>
                      )}
                      {visibleCols.status && (
                        <td>
                          <span className={`status-pill ${c.isActive ? 'pill-ok' : 'pill-muted'}`}>
                            {c.isActive ? 'ACTIVE' : 'INACTIVE'}
                          </span>
                        </td>
                      )}
                      {visibleCols.actions && (
                        <td>
                          <span className="action-buttons">
                            <button type="button" className="btn-outline" onClick={() => openEdit(c)} title="Edit consultant">
                              Edit
                            </button>
                            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(c)} title="Delete consultant">
                              Delete
                            </button>
                          </span>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="qs-footer">
            <span>Showing {pageSize} records per page</span>
            <div className="qs-pager">
              <button
                type="button"
                className="btn-outline"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ‹ Prev
              </button>
              <span className="qs-page-num">
                {sorted.length === 0 ? '1 / 0' : `${safePage} / ${pages}`}
              </span>
              <button
                type="button"
                className="btn-outline"
                disabled={safePage >= pages || sorted.length === 0}
                onClick={() => setPage((p) => Math.min(pages, p + 1))}
              >
                Next ›
              </button>
              <select
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                aria-label="Records per page"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>{n} / page</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {showAdd && (
        <Modal title={editing ? `Edit Consultant — ${editing.name}` : 'Add Consultant'}>
          <label>Consultant Name*
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Consultant Name" />
          </label>
          <label>Mobile Number
            <input type="tel" inputMode="numeric" value={mobile} onChange={(e) => setMobile(formatPkPhone(e.target.value))} placeholder="0300-0000000" maxLength={12} />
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
