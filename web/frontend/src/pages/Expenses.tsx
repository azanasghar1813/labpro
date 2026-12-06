// Expenses (§3.11) — Phase 5 fix of the original's defect #7: Add Expense
// could never save because the Vendor dropdown was empty and unmanageable.
// Vendors are a real entity here (managed in the Vendors view),
// and every expense links to one. Filters: From/To, Vendor, Purpose,
// Invoice. Totals shown for the filtered period.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Vendor {
  id: number;
  name: string;
  contact?: string | null;
  address?: string | null;
  isActive: boolean;
}

interface Expense {
  id: number;
  vendorId: number | null;
  vendor: string;
  purpose: string;
  category: string | null;
  invoiceNo: string | null;
  amount: number;
  date: string;
  recordedBy: string | null;
}

type SortKey = 'vendor' | 'date' | 'purpose' | 'category' | 'invoiceNo' | 'recordedBy' | 'amount';
type ColKey = 'vendor' | 'date' | 'purpose' | 'category' | 'invoiceNo' | 'recordedBy' | 'amount' | 'action';

const COLUMN_DEFS: { key: ColKey; label: string; defaultVisible: boolean }[] = [
  { key: 'vendor', label: 'Vendor Name', defaultVisible: true },
  { key: 'date', label: 'Date', defaultVisible: true },
  { key: 'purpose', label: 'Purpose', defaultVisible: true },
  { key: 'category', label: 'Category', defaultVisible: false },
  { key: 'invoiceNo', label: 'Invoice ID', defaultVisible: false },
  { key: 'recordedBy', label: 'Recorded By', defaultVisible: false },
  { key: 'amount', label: 'Amount', defaultVisible: true },
  { key: 'action', label: 'Action', defaultVisible: true },
];

function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fmtDate(val: string | null | undefined): string {
  if (!val) return '—';
  const s = String(val).slice(0, 10);
  const parts = s.split('-');
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return s;
}

function fmtMoney(n: number): string {
  return `Rs ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export default function Expenses() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [rows, setRows] = useState<Expense[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);

  // Applied filters
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [vendorId, setVendorId] = useState('');
  const [purpose, setPurpose] = useState('');
  const [invoice, setInvoice] = useState('');

  // Draft sidebar filters
  const [draftFrom, setDraftFrom] = useState(today());
  const [draftTo, setDraftTo] = useState(today());
  const [draftVendorId, setDraftVendorId] = useState('');
  const [draftPurpose, setDraftPurpose] = useState('');
  const [draftInvoice, setDraftInvoice] = useState('');

  const [activeTab, setActiveTab] = useState<'expenses' | 'vendors'>('expenses');
  const [showFilters, setShowFilters] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [showColsMenu, setShowColsMenu] = useState(false);
  const colsMenuRef = useRef<HTMLDivElement | null>(null);
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>(() => {
    const init = {} as Record<ColKey, boolean>;
    for (const c of COLUMN_DEFS) init[c.key] = c.defaultVisible;
    return init;
  });

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Expense form
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [fVendorId, setFVendorId] = useState('');
  const [fVendorSearch, setFVendorSearch] = useState('');
  const [vendorDropdownOpen, setVendorDropdownOpen] = useState(false);
  const vendorComboRef = useRef<HTMLDivElement | null>(null);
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

  async function load(overrides?: { from?: string; to?: string; vendorId?: string; purpose?: string; invoice?: string }) {
    const effFrom = overrides?.from ?? from;
    const effTo = overrides?.to ?? to;
    const effVendor = overrides?.vendorId ?? vendorId;
    const effPurpose = overrides?.purpose ?? purpose;
    const effInvoice = overrides?.invoice ?? invoice;

    setLoading(true);
    try {
      const q = new URLSearchParams({ dateFrom: effFrom, dateTo: effTo });
      if (effVendor) q.set('vendorId', effVendor);
      if (effPurpose.trim()) q.set('purpose', effPurpose.trim());
      if (effInvoice.trim()) q.set('invoice', effInvoice.trim());
      const d = await api.get<{ total: number; totalAmount: number; expenses: Expense[] }>(`/expenses?${q.toString()}`);
      setRows(d.expenses);
      setTotalAmount(d.totalAmount);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load expenses.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadVendors();
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (colsMenuRef.current && !colsMenuRef.current.contains(e.target as Node)) {
        setShowColsMenu(false);
      }
      if (vendorComboRef.current && !vendorComboRef.current.contains(e.target as Node)) {
        setVendorDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const activeVendors = useMemo(() => vendors.filter((v) => v.isActive), [vendors]);

  const filteredVendorsForCombo = useMemo(() => {
    const t = fVendorSearch.trim().toLowerCase();
    if (!t) return activeVendors;
    return activeVendors.filter((v) => v.name.toLowerCase().includes(t));
  }, [activeVendors, fVendorSearch]);

  const filteredAndSorted = useMemo(() => {
    const term = searchQ.trim().toLowerCase();
    const list = term
      ? rows.filter((e) => {
          return (
            e.vendor.toLowerCase().includes(term) ||
            e.purpose.toLowerCase().includes(term) ||
            (e.category || '').toLowerCase().includes(term) ||
            (e.invoiceNo || '').toLowerCase().includes(term) ||
            (e.recordedBy || '').toLowerCase().includes(term) ||
            String(e.amount).includes(term)
          );
        })
      : [...rows];

    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'vendor':
          cmp = a.vendor.localeCompare(b.vendor);
          break;
        case 'date':
          cmp = String(a.date).localeCompare(String(b.date));
          break;
        case 'purpose':
          cmp = a.purpose.localeCompare(b.purpose);
          break;
        case 'category':
          cmp = (a.category || '').localeCompare(b.category || '');
          break;
        case 'invoiceNo':
          cmp = (a.invoiceNo || '').localeCompare(b.invoiceNo || '');
          break;
        case 'recordedBy':
          cmp = (a.recordedBy || '').localeCompare(b.recordedBy || '');
          break;
        case 'amount':
          cmp = Number(a.amount) - Number(b.amount);
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [rows, searchQ, sortKey, sortDir]);

  const filteredSum = useMemo(
    () => filteredAndSorted.reduce((acc, r) => acc + Number(r.amount || 0), 0),
    [filteredAndSorted],
  );
  const avgAmount = filteredAndSorted.length > 0 ? filteredSum / filteredAndSorted.length : 0;

  const totalCount = filteredAndSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageItems = filteredAndSorted.slice(pageStart, pageStart + pageSize);
  const fromCount = totalCount === 0 ? 0 : pageStart + 1;
  const toCount = Math.min(totalCount, pageStart + pageItems.length);

  useEffect(() => {
    setPage(1);
  }, [searchQ, pageSize]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  function toggleCol(key: ColKey) {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function applyFilters() {
    setFrom(draftFrom);
    setTo(draftTo);
    setVendorId(draftVendorId);
    setPurpose(draftPurpose);
    setInvoice(draftInvoice);
    setPage(1);
    void load({
      from: draftFrom,
      to: draftTo,
      vendorId: draftVendorId,
      purpose: draftPurpose,
      invoice: draftInvoice,
    });
  }

  function resetFilters() {
    const t = today();
    setDraftFrom(t);
    setDraftTo(t);
    setDraftVendorId('');
    setDraftPurpose('');
    setDraftInvoice('');
    setFrom(t);
    setTo(t);
    setVendorId('');
    setPurpose('');
    setInvoice('');
    setSearchQ('');
    setPage(1);
    void load({ from: t, to: t, vendorId: '', purpose: '', invoice: '' });
  }

  function openAdd() {
    setEditing(null);
    setFVendorId('');
    setFVendorSearch('');
    setVendorDropdownOpen(false);
    setFPurpose('');
    setFCategory('');
    setFInvoice('');
    setFAmount('');
    setFDate(today());
    setShowForm(true);
    setError('');
    setToast('');
  }

  function openEdit(e: Expense) {
    setEditing(e);
    setFVendorId(e.vendorId ? String(e.vendorId) : '');
    setFVendorSearch(e.vendor || '');
    setVendorDropdownOpen(false);
    setFPurpose(e.purpose);
    setFCategory(e.category || '');
    setFInvoice(e.invoiceNo || '');
    setFAmount(String(e.amount));
    setFDate(String(e.date).slice(0, 10));
    setShowForm(true);
    setError('');
    setToast('');
  }

  async function saveExpense() {
    if (!fVendorId) {
      setError('Vendor is required.');
      return;
    }
    if (!fPurpose.trim()) {
      setError('Purpose is required.');
      return;
    }
    if (!fAmount || Number(fAmount) <= 0) {
      setError('Amount must be greater than 0.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body = {
        vendorId: Number(fVendorId),
        purpose: fPurpose.trim(),
        category: fCategory.trim() || undefined,
        invoiceNo: fInvoice.trim() || undefined,
        amount: Number(fAmount),
        date: fDate,
      };
      if (editing) {
        await api.put(`/expenses/${editing.id}`, body);
        setToast('Expense updated successfully.');
      } else {
        await api.post('/expenses', body);
        setToast('Expense added successfully.');
      }
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the expense.');
    } finally {
      setBusy(false);
    }
  }

  function openVendorAdd() {
    setEditingVendor(null);
    setVName('');
    setVContact('');
    setVAddress('');
    setVActive(true);
    setShowVendorForm(true);
    setError('');
    setToast('');
  }

  function openVendorEdit(v: Vendor) {
    setEditingVendor(v);
    setVName(v.name);
    setVContact(v.contact || '');
    setVAddress(v.address || '');
    setVActive(v.isActive);
    setShowVendorForm(true);
    setError('');
    setToast('');
  }

  async function saveVendor() {
    if (!vName.trim()) {
      setError('Vendor Name is required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (editingVendor) {
        await api.put(`/vendors/${editingVendor.id}`, {
          name: vName.trim(),
          contact: vContact.trim() || undefined,
          address: vAddress.trim() || undefined,
          isActive: vActive,
        });
        setToast('Vendor updated successfully.');
      } else {
        const res = await api.post<{ vendor?: Vendor }>('/vendors', {
          name: vName.trim(),
          contact: vContact.trim() || undefined,
          address: vAddress.trim() || undefined,
          isActive: vActive,
        });
        setToast('Vendor added successfully.');
        if (showForm && res.vendor) {
          setFVendorId(String(res.vendor.id));
          setFVendorSearch(res.vendor.name);
        }
      }
      setShowVendorForm(false);
      await loadVendors();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the vendor.');
    } finally {
      setBusy(false);
    }
  }

  async function doDelete() {
    if (!confirmDelete) return;
    setBusy(true);
    setError('');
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
    } finally {
      setBusy(false);
    }
  }

  const visibleColCount = COLUMN_DEFS.reduce((acc, c) => acc + (visibleCols[c.key] ? 1 : 0), 0);

  return (
    <div className={showFilters ? 'vf-layout' : 'sr-page'}>
      {/* Left Main Content */}
      <div className="sr-card" style={{ minWidth: 0 }}>
        <div className="qs-header-row">
          <h2 className="qs-heading">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="6" width="20" height="12" rx="2" />
              <circle cx="12" cy="12" r="2.5" />
              <path d="M6 12h.01M18 12h.01" />
            </svg>
            Expenses
          </h2>
          <div className="qs-header-actions">
            <button
              type="button"
              className="btn-outline"
              onClick={() => setActiveTab((t) => (t === 'expenses' ? 'vendors' : 'expenses'))}
            >
              {activeTab === 'expenses' ? `Vendors (${vendors.length})` : '← Back to Expenses'}
            </button>
            <button
              type="button"
              className="btn-outline"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
              </svg>
              {showFilters ? 'Hide Filters' : 'Show Filters'}
            </button>
            {activeTab === 'expenses' ? (
              <button type="button" className="qs-filter-btn" onClick={openAdd}>
                + Add Expense
              </button>
            ) : (
              <button type="button" className="qs-filter-btn" onClick={openVendorAdd}>
                + Add Vendor
              </button>
            )}
          </div>
        </div>

        {/* Summary KPI Cards */}
        <div className="exp-summary-grid">
          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#eef2ff', color: '#4f46e5' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Total Expenses</div>
              <div className="exp-kpi-val">{fmtMoney(searchQ.trim() ? filteredSum : totalAmount)}</div>
            </div>
          </div>

          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Records</div>
              <div className="exp-kpi-val">{totalCount}</div>
            </div>
          </div>

          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#eff6ff', color: '#0284c7' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <line x1="18" y1="20" x2="18" y2="10" />
                <line x1="12" y1="20" x2="12" y2="4" />
                <line x1="6" y1="20" x2="6" y2="14" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Average / Entry</div>
              <div className="exp-kpi-val">{fmtMoney(avgAmount)}</div>
            </div>
          </div>

          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#fffbeb', color: '#d97706' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Active Vendors</div>
              <div className="exp-kpi-val">{activeVendors.length}</div>
            </div>
          </div>
        </div>

        <PageMessages toast={toast} error={error} />

        {activeTab === 'expenses' ? (
          <>
            <div className="qs-toolbar">
              <div className="qs-toolbar-left">
                <input
                  className="qs-input"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Search..."
                  aria-label="Search expenses"
                />
                <span className="qs-count">
                  {fromCount}-{toCount} of {totalCount}
                </span>
              </div>

              <div className="qs-cols-wrap" ref={colsMenuRef}>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setShowColsMenu((v) => !v)}
                  aria-expanded={showColsMenu}
                >
                  Columns ⌄
                </button>
                {showColsMenu && (
                  <div className="qs-cols-menu sr-cols-menu">
                    <div className="qs-cols-title">SHOW/HIDE COLUMNS</div>
                    <div className="qs-cols-list">
                      {COLUMN_DEFS.map((c) => (
                        <label key={c.key} className="qs-col-item">
                          <input
                            type="checkbox"
                            checked={visibleCols[c.key]}
                            onChange={() => toggleCol(c.key)}
                          />
                          <span>{c.label}</span>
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
                      {visibleCols.vendor && (
                        <th>
                          <button type="button" className="qs-th-sort" onClick={() => toggleSort('vendor')}>
                            <span>VENDOR NAME</span>
                            <span className="qs-sort-arrows">{sortKey === 'vendor' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                          </button>
                        </th>
                      )}
                      {visibleCols.date && (
                        <th>
                          <button type="button" className="qs-th-sort" onClick={() => toggleSort('date')}>
                            <span>DATE</span>
                            <span className="qs-sort-arrows">{sortKey === 'date' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                          </button>
                        </th>
                      )}
                      {visibleCols.purpose && (
                        <th>
                          <button type="button" className="qs-th-sort" onClick={() => toggleSort('purpose')}>
                            <span>PURPOSE</span>
                            <span className="qs-sort-arrows">{sortKey === 'purpose' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                          </button>
                        </th>
                      )}
                      {visibleCols.category && (
                        <th>
                          <button type="button" className="qs-th-sort" onClick={() => toggleSort('category')}>
                            <span>CATEGORY</span>
                            <span className="qs-sort-arrows">{sortKey === 'category' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                          </button>
                        </th>
                      )}
                      {visibleCols.invoiceNo && (
                        <th>
                          <button type="button" className="qs-th-sort" onClick={() => toggleSort('invoiceNo')}>
                            <span>INVOICE ID</span>
                            <span className="qs-sort-arrows">{sortKey === 'invoiceNo' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                          </button>
                        </th>
                      )}
                      {visibleCols.recordedBy && (
                        <th>
                          <button type="button" className="qs-th-sort" onClick={() => toggleSort('recordedBy')}>
                            <span>RECORDED BY</span>
                            <span className="qs-sort-arrows">{sortKey === 'recordedBy' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                          </button>
                        </th>
                      )}
                      {visibleCols.amount && (
                        <th style={{ textAlign: 'right' }}>
                          <button type="button" className="qs-th-sort" onClick={() => toggleSort('amount')}>
                            <span>AMOUNT</span>
                            <span className="qs-sort-arrows">{sortKey === 'amount' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                          </button>
                        </th>
                      )}
                      {visibleCols.action && <th style={{ textAlign: 'center', width: 96 }}>ACTION</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={visibleColCount} className="qs-empty">
                          <div className="qs-empty-inner">Loading expenses…</div>
                        </td>
                      </tr>
                    ) : pageItems.length === 0 ? (
                      <tr>
                        <td colSpan={visibleColCount} className="qs-empty">
                          <div className="qs-empty-inner">No records found</div>
                        </td>
                      </tr>
                    ) : (
                      pageItems.map((e) => (
                        <tr key={e.id}>
                          {visibleCols.vendor && (
                            <td>
                              <strong>{e.vendor}</strong>
                            </td>
                          )}
                          {visibleCols.date && <td>{fmtDate(e.date)}</td>}
                          {visibleCols.purpose && <td>{e.purpose}</td>}
                          {visibleCols.category && <td>{e.category || '—'}</td>}
                          {visibleCols.invoiceNo && <td>{e.invoiceNo || '—'}</td>}
                          {visibleCols.recordedBy && <td>{e.recordedBy || '—'}</td>}
                          {visibleCols.amount && (
                            <td style={{ textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                              {fmtMoney(e.amount)}
                            </td>
                          )}
                          {visibleCols.action && (
                            <td style={{ textAlign: 'center' }}>
                              <div className="inv-row-actions">
                                <button
                                  type="button"
                                  className="inv-icon-btn"
                                  onClick={() => openEdit(e)}
                                  title="Edit expense"
                                  aria-label={`Edit ${e.purpose}`}
                                >
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  className="inv-icon-btn danger"
                                  onClick={() =>
                                    setConfirmDelete({
                                      kind: 'expense',
                                      id: e.id,
                                      label: `${e.vendor} — ${e.purpose} (${fmtMoney(e.amount)})`,
                                    })
                                  }
                                  title="Delete expense"
                                  aria-label={`Delete ${e.purpose}`}
                                >
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                    <polyline points="3 6 5 6 21 6" />
                                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                    <path d="M10 11v6" />
                                    <path d="M14 11v6" />
                                  </svg>
                                </button>
                              </div>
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
                    {totalCount === 0 ? '1 / 0' : `${safePage} / ${totalPages}`}
                  </span>
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={safePage >= totalPages || totalCount === 0}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next ›
                  </button>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    aria-label="Records per page"
                  >
                    <option value={10}>10 / page</option>
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>
                </div>
              </div>
            </div>
          </>
        ) : (
          /* Vendors Management Table */
          <div className="qs-table-card">
            <div className="qs-table-scroll">
              <table className="qs-table">
                <thead>
                  <tr>
                    <th>VENDOR NAME</th>
                    <th>CONTACT</th>
                    <th>ADDRESS</th>
                    <th>STATUS</th>
                    <th style={{ textAlign: 'center', width: 96 }}>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {vendors.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="qs-empty">
                        <div className="qs-empty-inner">No vendors yet. Add one to start recording expenses.</div>
                      </td>
                    </tr>
                  ) : (
                    vendors.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <strong>{v.name}</strong>
                        </td>
                        <td>{v.contact || '—'}</td>
                        <td>{v.address || '—'}</td>
                        <td>
                          <span className={`status-pill ${v.isActive ? 'pill-ok' : 'pill-muted'}`}>
                            {v.isActive ? 'ACTIVE' : 'INACTIVE'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div className="inv-row-actions">
                            <button
                              type="button"
                              className="inv-icon-btn"
                              onClick={() => openVendorEdit(v)}
                              title="Edit vendor"
                              aria-label={`Edit ${v.name}`}
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="inv-icon-btn danger"
                              onClick={() => setConfirmDelete({ kind: 'vendor', id: v.id, label: v.name })}
                              title="Delete vendor"
                              aria-label={`Delete ${v.name}`}
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                <path d="M10 11v6" />
                                <path d="M14 11v6" />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Right Filters Sidebar (toggleable) */}
      {showFilters && (
      <aside className="vf-filters-card">
        <div className="vf-filters-head">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <span
              aria-hidden="true"
              style={{
                width: 24,
                height: 24,
                borderRadius: 6,
                background: '#4f46e5',
                color: '#fff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
              </svg>
            </span>
            FILTERS
          </span>
          <button
            type="button"
            className="vf-reset-btn"
            onClick={resetFilters}
            title="Reset filters"
            aria-label="Reset filters"
          >
            ↺
          </button>
        </div>

        <div className="wl-filter-group">
          <span className="wl-group-label">DATE RANGE</span>
          <label className="field">
            <span>From</span>
            <input type="date" value={draftFrom} onChange={(e) => setDraftFrom(e.target.value)} />
          </label>
          <label className="field">
            <span>To</span>
            <input type="date" value={draftTo} onChange={(e) => setDraftTo(e.target.value)} />
          </label>
        </div>

        <div className="wl-filter-group">
          <label className="field">
            <span>Vendor</span>
            <select value={draftVendorId} onChange={(e) => setDraftVendorId(e.target.value)}>
              <option value="">All Vendors</option>
              {activeVendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Purpose</span>
            <input
              value={draftPurpose}
              onChange={(e) => setDraftPurpose(e.target.value)}
              placeholder="Filter by purpose..."
            />
          </label>

          <label className="field">
            <span>Invoice No.</span>
            <input
              value={draftInvoice}
              onChange={(e) => setDraftInvoice(e.target.value)}
              placeholder="Filter by invoice..."
            />
          </label>
        </div>

        <div className="vf-filter-footer">
          <button type="button" className="btn-outline" onClick={resetFilters}>
            CANCEL
          </button>
          <button type="button" className="qs-filter-btn" onClick={applyFilters}>
            🔍 APPLY
          </button>
        </div>
      </aside>
      )}

      {/* Purple-Header Add / Edit Expense Modal */}
      {showForm && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowForm(false);
          }}
        >
          <div className="modal exp-modal" role="dialog" aria-modal="true" aria-labelledby="exp-modal-title">
            <div className="exp-modal-head">
              <h3 id="exp-modal-title">{editing ? 'Edit Expense' : 'Add Expense'}</h3>
              <button
                type="button"
                className="exp-modal-close"
                onClick={() => setShowForm(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="exp-modal-body">
              <div className="inv-form-grid">
                <div className="inv-field-full inv-field" ref={vendorComboRef}>
                  <label>
                    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>
                        Vendor<span className="inv-req">*</span>
                      </span>
                      <button
                        type="button"
                        onClick={openVendorAdd}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#4f46e5',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        + Add Vendor
                      </button>
                    </span>
                    <div className="inv-combo">
                      <input
                        value={fVendorSearch}
                        onFocus={() => setVendorDropdownOpen(true)}
                        onChange={(e) => {
                          setFVendorSearch(e.target.value);
                          setFVendorId('');
                          setVendorDropdownOpen(true);
                        }}
                        placeholder="Search vendor..."
                      />
                      {vendorDropdownOpen && (
                        <div className="inv-combo-menu">
                          {filteredVendorsForCombo.length === 0 ? (
                            <div style={{ padding: '0.55rem 0.75rem', fontSize: '0.8rem', color: '#64748b' }}>
                              No matching active vendors. Click "+ Add Vendor" above.
                            </div>
                          ) : (
                            filteredVendorsForCombo.map((v) => (
                              <button
                                key={v.id}
                                type="button"
                                className="inv-combo-item"
                                onClick={() => {
                                  setFVendorId(String(v.id));
                                  setFVendorSearch(v.name);
                                  setVendorDropdownOpen(false);
                                }}
                              >
                                <span>{v.name}</span>
                                {v.contact && (
                                  <span style={{ fontSize: '0.74rem', color: '#64748b' }}>{v.contact}</span>
                                )}
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </label>
                </div>

                <label>
                  <span>
                    Purpose<span className="inv-req">*</span>
                  </span>
                  <input
                    value={fPurpose}
                    onChange={(e) => setFPurpose(e.target.value)}
                    placeholder="e.g. Reagents, Utilities..."
                  />
                </label>

                <label>
                  <span>Invoice ID</span>
                  <input
                    value={fInvoice}
                    onChange={(e) => setFInvoice(e.target.value)}
                    placeholder="Invoice No."
                  />
                </label>

                <label>
                  <span>
                    Amount<span className="inv-req">*</span>
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={fAmount}
                    onChange={(e) => setFAmount(e.target.value)}
                    placeholder="0.00"
                  />
                </label>

                <label>
                  <span>
                    Date<span className="inv-req">*</span>
                  </span>
                  <input type="date" value={fDate} onChange={(e) => setFDate(e.target.value)} />
                </label>

                <div className="inv-field-full inv-field">
                  <label>
                    <span>Category</span>
                    <input
                      value={fCategory}
                      onChange={(e) => setFCategory(e.target.value)}
                      placeholder="e.g. Stationery, Utilities, Reagents (optional)"
                    />
                  </label>
                </div>
              </div>

              {error && (
                <p className="error-msg" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                  {error}
                </p>
              )}
            </div>

            <div className="exp-modal-footer">
              <button type="button" className="btn-outline" onClick={() => setShowForm(false)}>
                CANCEL
              </button>
              <button type="button" className="qs-filter-btn" disabled={busy} onClick={() => void saveExpense()}>
                {busy ? 'Saving…' : 'SAVE'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Vendor Modal */}
      {showVendorForm && (
        <Modal title={editingVendor ? `Edit Vendor — ${editingVendor.name}` : 'Add Vendor'}>
          <label>
            Vendor Name*
            <input value={vName} onChange={(e) => setVName(e.target.value)} placeholder="Vendor Name" />
          </label>
          <label>
            Contact
            <input value={vContact} onChange={(e) => setVContact(e.target.value)} placeholder="0300-0000000" />
          </label>
          <label>
            Address
            <input value={vAddress} onChange={(e) => setVAddress(e.target.value)} placeholder="Address" />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={vActive} onChange={(e) => setVActive(e.target.checked)} /> Active
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveVendor()}>
              Save
            </button>
            <button type="button" className="btn-outline" onClick={() => setShowVendorForm(false)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title={confirmDelete.kind === 'expense' ? 'Delete Expense' : 'Delete Vendor'}>
          <p>
            Delete {confirmDelete.kind} “{confirmDelete.label}”? This cannot be undone.
          </p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete()}>
              Delete
            </button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
