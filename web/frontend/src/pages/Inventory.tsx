// Inventory (§3.12): stock items with in/out transactions and a running
// balance per item. Low-stock (balance at/below threshold) and expiry
// (within 60 days, or expired) warnings are shown at the top and on each
// row. OUT beyond the balance is refused server-side.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Txn {
  id: number;
  type: 'IN' | 'OUT';
  quantity: number;
  balanceAfter: number | null;
  notes: string | null;
  recordedBy: string | null;
  createdAt: string;
}

interface Item {
  id: number;
  name: string;
  company: string | null;
  quantity: number;
  balance: number;
  lowStockThreshold: number;
  expireDate: string | null;
  lastReceived: string | null;
  code: string | null;
  status: string | null;
  lowStock: boolean;
  expiringSoon: boolean;
  expired: boolean;
  daysUntilExpiry: number | null;
  totalIn: number;
  totalOut: number;
  transactions: Txn[];
}

interface Warning {
  id: number;
  name: string;
  balance: number;
  expireDate: string | null;
  warnings: string[];
}

interface CatalogTest {
  id: number;
  name: string;
}

type SortKey = 'name' | 'expireDate' | 'lastReceived' | 'company' | 'code' | 'lowStockThreshold' | 'status' | 'balance';
type ColKey = 'name' | 'expireDate' | 'lastReceived' | 'company' | 'code' | 'lowStockThreshold' | 'status' | 'inOut' | 'balance' | 'action';

const COLUMN_DEFS: { key: ColKey; label: string; defaultVisible: boolean }[] = [
  { key: 'name', label: 'Name', defaultVisible: true },
  { key: 'expireDate', label: 'Exp Date', defaultVisible: true },
  { key: 'lastReceived', label: 'Last Received', defaultVisible: true },
  { key: 'company', label: 'Company', defaultVisible: false },
  { key: 'code', label: 'SKU / Code', defaultVisible: false },
  { key: 'lowStockThreshold', label: 'Warning Level', defaultVisible: false },
  { key: 'status', label: 'Status', defaultVisible: false },
  { key: 'inOut', label: 'In / Out', defaultVisible: false },
  { key: 'balance', label: 'Balance', defaultVisible: true },
  { key: 'action', label: 'Action', defaultVisible: true },
];

function fmtDate(val: string | null | undefined): string {
  if (!val) return '—';
  const s = String(val).slice(0, 10);
  const parts = s.split('-');
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return s;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function Inventory() {
  const [items, setItems] = useState<Item[]>([]);
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [showWarningsDetail, setShowWarningsDetail] = useState(false);

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [showColsMenu, setShowColsMenu] = useState(false);
  const colsMenuRef = useRef<HTMLDivElement | null>(null);
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>(() => {
    const init = {} as Record<ColKey, boolean>;
    for (const c of COLUMN_DEFS) init[c.key] = c.defaultVisible;
    return init;
  });

  // Add / Edit modal state
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [itemKind, setItemKind] = useState<'CONSUMABLE' | 'NON-CONSUMABLE'>('CONSUMABLE');
  const [fName, setFName] = useState('');
  const [fCompany, setFCompany] = useState('');
  const [fCode, setFCode] = useState('');
  const [fQuantity, setFQuantity] = useState('');
  const [fThreshold, setFThreshold] = useState('10');
  const [fExpire, setFExpire] = useState('');
  const [fNote, setFNote] = useState('');

  // Consumable test search picker
  const [testResults, setTestResults] = useState<CatalogTest[]>([]);
  const [testDropdownOpen, setTestDropdownOpen] = useState(false);
  const testComboRef = useRef<HTMLDivElement | null>(null);

  // Adjust Stock modal state
  const [showAdjust, setShowAdjust] = useState(false);
  const [adjustItem, setAdjustItem] = useState<Item | null>(null);
  const [adjSearch, setAdjSearch] = useState('');
  const [adjDropdownOpen, setAdjDropdownOpen] = useState(false);
  const [adjType, setAdjType] = useState<'IN' | 'OUT'>('IN');
  const [adjQty, setAdjQty] = useState('');
  const [adjNotes, setAdjNotes] = useState('');
  const adjComboRef = useRef<HTMLDivElement | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<Item | null>(null);

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      params.set('sort', 'name');
      const d = await api.get<{ items: Item[] }>(`/inventory?${params.toString()}`);
      setItems(d.items);
      const w = await api.get<{ warnings: Warning[] }>('/inventory/warnings');
      setWarnings(w.warnings);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load inventory.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (colsMenuRef.current && !colsMenuRef.current.contains(e.target as Node)) {
        setShowColsMenu(false);
      }
      if (testComboRef.current && !testComboRef.current.contains(e.target as Node)) {
        setTestDropdownOpen(false);
      }
      if (adjComboRef.current && !adjComboRef.current.contains(e.target as Node)) {
        setAdjDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Live search for consumable test names
  useEffect(() => {
    if (!showForm || editing || itemKind !== 'CONSUMABLE' || !testDropdownOpen) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get<{ tests: CatalogTest[] }>(`/tests/search?q=${encodeURIComponent(fName.trim())}`);
        if (!cancelled) setTestResults(res.tests || []);
      } catch {
        if (!cancelled) setTestResults([]);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fName, showForm, editing, itemKind, testDropdownOpen]);

  const filteredAndSorted = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = term
      ? items.filter((it) => {
          return (
            it.name.toLowerCase().includes(term) ||
            (it.company || '').toLowerCase().includes(term) ||
            (it.code || '').toLowerCase().includes(term) ||
            (it.status || '').toLowerCase().includes(term) ||
            String(it.balance).includes(term)
          );
        })
      : [...items];

    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'expireDate':
          cmp = (a.expireDate || '9999-12-31').localeCompare(b.expireDate || '9999-12-31');
          break;
        case 'lastReceived':
          cmp = (a.lastReceived || '').localeCompare(b.lastReceived || '');
          break;
        case 'company':
          cmp = (a.company || '').localeCompare(b.company || '');
          break;
        case 'code':
          cmp = (a.code || '').localeCompare(b.code || '');
          break;
        case 'lowStockThreshold':
          cmp = a.lowStockThreshold - b.lowStockThreshold;
          break;
        case 'status':
          cmp = (a.status || '').localeCompare(b.status || '');
          break;
        case 'balance':
          cmp = a.balance - b.balance;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [items, q, sortKey, sortDir]);

  const total = filteredAndSorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageItems = filteredAndSorted.slice(pageStart, pageStart + pageSize);
  const fromCount = total === 0 ? 0 : pageStart + 1;
  const toCount = Math.min(total, pageStart + pageItems.length);

  useEffect(() => {
    setPage(1);
  }, [q, statusFilter, pageSize]);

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

  function toggleExpand(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openAdd() {
    setEditing(null);
    setItemKind('CONSUMABLE');
    setFName('');
    setFCompany('');
    setFCode('');
    setFQuantity('');
    setFThreshold('10');
    setFExpire('');
    setFNote('');
    setTestResults([]);
    setTestDropdownOpen(false);
    setShowForm(true);
    setError('');
    setToast('');
  }

  function openEdit(it: Item) {
    setEditing(it);
    setItemKind('NON-CONSUMABLE');
    setFName(it.name);
    setFCompany(it.company || '');
    setFCode(it.code || '');
    setFQuantity('');
    setFThreshold(String(it.lowStockThreshold));
    setFExpire(it.expireDate ? String(it.expireDate).slice(0, 10) : '');
    setFNote('');
    setShowForm(true);
    setError('');
    setToast('');
  }

  function openAdjustModal(it: Item | null) {
    setAdjustItem(it);
    setAdjSearch(it ? it.name : '');
    setAdjDropdownOpen(false);
    setAdjType('IN');
    setAdjQty('');
    setAdjNotes('');
    setError('');
    setToast('');
    setShowAdjust(true);
  }

  async function saveItem() {
    if (!fName.trim()) {
      setError('Inventory Item name is required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (editing) {
        await api.put(`/inventory/${editing.id}`, {
          name: fName.trim(),
          company: fCompany.trim() || undefined,
          code: fCode.trim() || undefined,
          expireDate: fExpire || undefined,
          lowStockThreshold: Number(fThreshold) || 0,
        });
        setToast('Inventory item updated successfully.');
      } else {
        await api.post('/inventory', {
          name: fName.trim(),
          company: fCompany.trim() || undefined,
          code: fCode.trim() || undefined,
          quantity: fQuantity ? Number(fQuantity) : 0,
          lowStockThreshold: Number(fThreshold) || 0,
          expireDate: fExpire || undefined,
        });
        setToast('Inventory item added successfully.');
      }
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the inventory item.');
    } finally {
      setBusy(false);
    }
  }

  async function saveAdjust() {
    if (!adjustItem) {
      setError('Please select a stock item.');
      return;
    }
    if (!adjQty || Number(adjQty) <= 0) {
      setError('Quantity must be greater than 0.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const d = await api.post<{ message: string }>(`/inventory/${adjustItem.id}/adjust`, {
        type: adjType,
        quantity: Number(adjQty),
        notes: adjNotes.trim() || undefined,
      });
      setToast(d.message);
      setShowAdjust(false);
      setAdjustItem(null);
      setAdjQty('');
      setAdjNotes('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not adjust stock.');
    } finally {
      setBusy(false);
    }
  }

  async function doDelete() {
    if (!confirmDelete) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/inventory/${confirmDelete.id}`);
      setToast('Inventory item deleted successfully.');
      setConfirmDelete(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the inventory item.');
    } finally {
      setBusy(false);
    }
  }

  function exportPdf() {
    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) {
      setError('Popup blocked. Allow popups to export PDF.');
      return;
    }
    const rowsHtml = filteredAndSorted
      .map(
        (it, idx) => `<tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(it.name)}</td>
          <td>${escapeHtml(it.company || '—')}</td>
          <td>${escapeHtml(it.code || '—')}</td>
          <td>${escapeHtml(fmtDate(it.expireDate))}</td>
          <td>${escapeHtml(fmtDate(it.lastReceived))}</td>
          <td style="text-align:right">${it.balance}</td>
          <td>${escapeHtml(it.status || '—')}</td>
        </tr>`,
      )
      .join('');
    win.document.write(`<!doctype html><html><head><title>Inventory Report</title>
      <style>
        body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a; }
        h1 { font-size: 20px; margin: 0 0 4px; }
        p { font-size: 12px; color: #475569; margin: 0 0 16px; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { border: 1px solid #cbd5e1; padding: 7px 10px; text-align: left; }
        th { background: #0284c7; color: #fff; text-transform: uppercase; font-size: 11px; }
        tr:nth-child(even) td { background: #f8fafc; }
      </style></head><body>
      <h1>Inventory Stock Report</h1>
      <p>Generated ${new Date().toLocaleString()} &middot; ${filteredAndSorted.length} item(s)</p>
      <table>
        <thead><tr><th>#</th><th>Name</th><th>Company</th><th>SKU</th><th>Exp Date</th><th>Last Received</th><th>Balance</th><th>Status</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="8">No inventory records.</td></tr>'}</tbody>
      </table>
      <script>window.onload = function () { window.print(); };</script>
      </body></html>`);
    win.document.close();
  }

  const adjFilteredItems = useMemo(() => {
    const t = adjSearch.trim().toLowerCase();
    if (!t) return items;
    return items.filter((it) => it.name.toLowerCase().includes(t) || (it.code || '').toLowerCase().includes(t));
  }, [items, adjSearch]);

  const visibleColCount =
    1 + COLUMN_DEFS.reduce((acc, c) => acc + (visibleCols[c.key] ? 1 : 0), 0);

  return (
    <div className="sr-page">
      <div className="sr-card">
        <div className="qs-header-row">
          <div>
            <h2 className="qs-heading">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                <line x1="12" y1="22.08" x2="12" y2="12" />
              </svg>
              Inventory
            </h2>
            <p className="inv-subtitle">Manage stock items, receipts, warnings, and demand.</p>
          </div>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={exportPdf}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
              Export PDF
            </button>
            <button type="button" className="btn-outline" onClick={() => openAdjustModal(null)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <line x1="1" y1="14" x2="7" y2="14" />
                <line x1="9" y1="8" x2="15" y2="8" />
                <line x1="17" y1="16" x2="23" y2="16" />
              </svg>
              Adjust Stock
            </button>
            <button type="button" className="qs-filter-btn" onClick={openAdd}>
              + Add Inventory
            </button>
          </div>
        </div>

        <PageMessages toast={toast} error={error} />

        {warnings.length > 0 && (
          <>
            <div className="inv-warnings-bar" role="alert">
              <span>
                <strong>⚠ {warnings.length} Stock Warning{warnings.length > 1 ? 's' : ''}:</strong>{' '}
                {warnings.slice(0, 2).map((w) => `${w.name} (${w.warnings.join(', ')})`).join(' • ')}
                {warnings.length > 2 ? ` +${warnings.length - 2} more` : ''}
              </span>
              <button
                type="button"
                className="btn-outline"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.76rem' }}
                onClick={() => setShowWarningsDetail((v) => !v)}
              >
                {showWarningsDetail ? 'Hide Details' : 'View All'}
              </button>
            </div>
            {showWarningsDetail && (
              <ul className="inv-warnings-list">
                {warnings.map((w) => (
                  <li key={w.id}>
                    <strong>{w.name}</strong> (Balance: {w.balance}) — {w.warnings.join('; ')}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        <div className="qs-toolbar">
          <div className="qs-toolbar-left">
            <input
              className="qs-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name, balance..."
              aria-label="Search inventory items"
            />
            <span className="qs-count">
              {fromCount}-{toCount} of {total}
            </span>
            <select
              className="qs-input"
              style={{ width: 'auto', minWidth: 135 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by stock status"
            >
              <option value="">All Statuses</option>
              <option value="In Stock">In Stock</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Out of Stock">Out of Stock</option>
              <option value="Expired">Expired</option>
            </select>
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
                  <th style={{ width: 42 }} aria-label="Expand" />
                  {visibleCols.name && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('name')}>
                        <span>NAME</span>
                        <span className="qs-sort-arrows">{sortKey === 'name' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.expireDate && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('expireDate')}>
                        <span>EXP DATE</span>
                        <span className="qs-sort-arrows">{sortKey === 'expireDate' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.lastReceived && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('lastReceived')}>
                        <span>LAST RECEIVED</span>
                        <span className="qs-sort-arrows">{sortKey === 'lastReceived' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.company && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('company')}>
                        <span>COMPANY</span>
                        <span className="qs-sort-arrows">{sortKey === 'company' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.code && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('code')}>
                        <span>SKU / CODE</span>
                        <span className="qs-sort-arrows">{sortKey === 'code' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.lowStockThreshold && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('lowStockThreshold')}>
                        <span>WARNING LEVEL</span>
                        <span className="qs-sort-arrows">{sortKey === 'lowStockThreshold' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.status && (
                    <th>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('status')}>
                        <span>STATUS</span>
                        <span className="qs-sort-arrows">{sortKey === 'status' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.inOut && <th>IN / OUT</th>}
                  {visibleCols.balance && (
                    <th style={{ textAlign: 'right' }}>
                      <button type="button" className="qs-th-sort" onClick={() => toggleSort('balance')}>
                        <span>BALANCE</span>
                        <span className="qs-sort-arrows">{sortKey === 'balance' ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                      </button>
                    </th>
                  )}
                  {visibleCols.action && <th style={{ textAlign: 'center', width: 120 }}>ACTION</th>}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={visibleColCount} className="qs-empty">
                      <div className="qs-empty-inner">Loading inventory…</div>
                    </td>
                  </tr>
                ) : pageItems.length === 0 ? (
                  <tr>
                    <td colSpan={visibleColCount} className="qs-empty">
                      <div className="qs-empty-inner">No inventory items found.</div>
                    </td>
                  </tr>
                ) : (
                  pageItems.map((it) => {
                    const isExp = expanded.has(it.id);
                    const expTooltip =
                      it.daysUntilExpiry !== null && it.daysUntilExpiry <= 60
                        ? it.daysUntilExpiry < 0
                          ? `Expired ${-it.daysUntilExpiry} day(s) ago`
                          : `Expires in ${it.daysUntilExpiry} day(s)`
                        : undefined;

                    return (
                      <Fragment key={it.id}>
                        <tr>
                          <td>
                            <button
                              type="button"
                              className="crit-expand-btn"
                              onClick={() => toggleExpand(it.id)}
                              aria-label={`Expand ${it.name}`}
                              title="Show stock transactions"
                            >
                              {isExp ? '−' : '+'}
                            </button>
                          </td>
                          {visibleCols.name && (
                            <td>
                              <strong>{it.name}</strong>
                              {it.lowStock && (
                                <span className="status-pill pill-warn" style={{ marginLeft: 8, fontSize: '0.7rem' }}>
                                  Low Stock
                                </span>
                              )}
                            </td>
                          )}
                          {visibleCols.expireDate && (
                            <td title={expTooltip}>
                              {it.expired ? (
                                <span className="inv-exp-bad">
                                  {fmtDate(it.expireDate)} <span aria-hidden="true">⚠</span>
                                </span>
                              ) : it.expiringSoon ? (
                                <span className="inv-exp-warn">
                                  {fmtDate(it.expireDate)} <span aria-hidden="true">⚠</span>
                                </span>
                              ) : (
                                fmtDate(it.expireDate)
                              )}
                            </td>
                          )}
                          {visibleCols.lastReceived && <td>{fmtDate(it.lastReceived)}</td>}
                          {visibleCols.company && <td>{it.company || '—'}</td>}
                          {visibleCols.code && <td>{it.code || '—'}</td>}
                          {visibleCols.lowStockThreshold && <td>{it.lowStockThreshold}</td>}
                          {visibleCols.status && (
                            <td>
                              <span
                                className={`status-pill ${
                                  it.status === 'In Stock'
                                    ? 'pill-ok'
                                    : it.status === 'Low Stock'
                                      ? 'pill-warn'
                                      : 'pill-muted'
                                }`}
                              >
                                {it.status || '—'}
                              </span>
                            </td>
                          )}
                          {visibleCols.inOut && (
                            <td>
                              {it.totalIn} / {it.totalOut}
                            </td>
                          )}
                          {visibleCols.balance && (
                            <td style={{ textAlign: 'right', fontWeight: 700, color: it.lowStock ? '#b45309' : '#0f172a' }}>
                              {it.balance}
                            </td>
                          )}
                          {visibleCols.action && (
                            <td style={{ textAlign: 'center' }}>
                              <div className="inv-row-actions">
                                <button
                                  type="button"
                                  className="inv-adjust-btn"
                                  onClick={() => openAdjustModal(it)}
                                  title="Adjust Stock (In / Out)"
                                  aria-label={`Adjust ${it.name}`}
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                                    <line x1="4" y1="21" x2="4" y2="14" />
                                    <line x1="4" y1="10" x2="4" y2="3" />
                                    <line x1="12" y1="21" x2="12" y2="12" />
                                    <line x1="12" y1="8" x2="12" y2="3" />
                                    <line x1="20" y1="21" x2="20" y2="16" />
                                    <line x1="20" y1="12" x2="20" y2="3" />
                                    <line x1="1" y1="14" x2="7" y2="14" />
                                    <line x1="9" y1="8" x2="15" y2="8" />
                                    <line x1="17" y1="16" x2="23" y2="16" />
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  className="inv-icon-btn"
                                  onClick={() => openEdit(it)}
                                  title="Edit item"
                                  aria-label={`Edit ${it.name}`}
                                >
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  className="inv-icon-btn danger"
                                  onClick={() => setConfirmDelete(it)}
                                  title="Delete item"
                                  aria-label={`Delete ${it.name}`}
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
                        {isExp && (
                          <tr className="expanded-row">
                            <td colSpan={visibleColCount} style={{ background: '#f8fafc', padding: '0.85rem 1rem' }}>
                              <p className="muted" style={{ margin: '0 0 0.5rem 0', fontSize: '0.8rem' }}>
                                Total In: <strong>{it.totalIn}</strong> &middot; Total Out: <strong>{it.totalOut}</strong> &middot; Balance:{' '}
                                <strong>{it.balance}</strong> &middot; Warning Level: <strong>{it.lowStockThreshold}</strong>
                              </p>
                              {it.transactions.length === 0 ? (
                                <p className="muted" style={{ margin: 0, fontSize: '0.8rem' }}>
                                  No transactions recorded yet.
                                </p>
                              ) : (
                                <table className="table" style={{ background: '#fff', fontSize: '0.8rem' }}>
                                  <thead>
                                    <tr>
                                      <th>Type</th>
                                      <th>Quantity</th>
                                      <th>Balance After</th>
                                      <th>Notes</th>
                                      <th>Recorded By</th>
                                      <th>Date</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {it.transactions.map((t) => (
                                      <tr key={t.id}>
                                        <td>
                                          <span className={`status-pill ${t.type === 'IN' ? 'pill-ok' : 'pill-warn'}`}>
                                            {t.type}
                                          </span>
                                        </td>
                                        <td>{t.quantity}</td>
                                        <td>{t.balanceAfter ?? '—'}</td>
                                        <td>{t.notes || '—'}</td>
                                        <td>{t.recordedBy || '—'}</td>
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
                    );
                  })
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
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                className="btn-outline"
                disabled={safePage >= totalPages}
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
      </div>

      {/* Add / Edit Inventory Modal */}
      {showForm && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowForm(false);
          }}
        >
          <div className="modal inv-modal" role="dialog" aria-modal="true" aria-labelledby="inv-form-title">
            <div className="inv-modal-head">
              <div>
                <h3 id="inv-form-title">{editing ? `Edit Inventory — ${editing.name}` : 'Add Inventory'}</h3>
                <p>Capture stock details for consumable or non-consumable items.</p>
              </div>
              <button
                type="button"
                className="inv-modal-close"
                onClick={() => setShowForm(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            {!editing && (
              <div className="inv-seg-tabs" role="tablist" aria-label="Inventory item type">
                <button
                  type="button"
                  role="tab"
                  aria-selected={itemKind === 'CONSUMABLE'}
                  className={`inv-seg-btn ${itemKind === 'CONSUMABLE' ? 'active' : ''}`}
                  onClick={() => {
                    setItemKind('CONSUMABLE');
                    setTestDropdownOpen(false);
                  }}
                >
                  CONSUMABLE
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={itemKind === 'NON-CONSUMABLE'}
                  className={`inv-seg-btn ${itemKind === 'NON-CONSUMABLE' ? 'active' : ''}`}
                  onClick={() => {
                    setItemKind('NON-CONSUMABLE');
                    setTestDropdownOpen(false);
                  }}
                >
                  NON-CONSUMABLE
                </button>
              </div>
            )}

            <div className="inv-form-grid">
              <div className="inv-field-full inv-field" ref={testComboRef}>
                <label>
                  <span>
                    {!editing && itemKind === 'NON-CONSUMABLE' ? 'Inventory Item Name' : 'Inventory Item'}
                    <span className="inv-req">*</span>
                  </span>
                  <div className="inv-combo">
                    <input
                      value={fName}
                      onFocus={() => {
                        if (!editing && itemKind === 'CONSUMABLE') setTestDropdownOpen(true);
                      }}
                      onChange={(e) => {
                        setFName(e.target.value);
                        if (!editing && itemKind === 'CONSUMABLE') setTestDropdownOpen(true);
                      }}
                      placeholder={
                        !editing && itemKind === 'CONSUMABLE'
                          ? 'Search test or type item name...'
                          : 'Enter item name...'
                      }
                    />
                    {!editing && itemKind === 'CONSUMABLE' && testDropdownOpen && testResults.length > 0 && (
                      <div className="inv-combo-menu">
                        {testResults.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            className="inv-combo-item"
                            onClick={() => {
                              setFName(t.name);
                              setTestDropdownOpen(false);
                            }}
                          >
                            <span>{t.name}</span>
                            <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Test</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </label>
              </div>

              <label>
                <span>Expiry Date</span>
                <input type="date" value={fExpire} onChange={(e) => setFExpire(e.target.value)} />
              </label>

              <label>
                <span>Company</span>
                <input value={fCompany} onChange={(e) => setFCompany(e.target.value)} placeholder="Supplier / Company" />
              </label>

              {!editing ? (
                <label>
                  <span>
                    {itemKind === 'CONSUMABLE' ? 'Quantity (No. Of Tests)' : 'Quantity'}
                    <span className="inv-req">*</span>
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={fQuantity}
                    onChange={(e) => setFQuantity(e.target.value)}
                    placeholder="0"
                  />
                </label>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', fontSize: '0.78rem', color: '#64748b' }}>
                  Quantity changes go through Adjust Stock (In/Out), never by editing the balance directly.
                </div>
              )}

              <label>
                <span>
                  Warning Level<span className="inv-req">*</span>
                </span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={fThreshold}
                  onChange={(e) => setFThreshold(e.target.value)}
                  placeholder="10"
                />
              </label>

              <div className="inv-field-full inv-field">
                <label>
                  <span>SKU / Code</span>
                  <input value={fCode} onChange={(e) => setFCode(e.target.value)} placeholder="Item code or SKU" />
                </label>
              </div>

              {!editing && (
                <div className="inv-field-full inv-field">
                  <label>
                    <span>Note</span>
                    <textarea
                      rows={2}
                      value={fNote}
                      onChange={(e) => setFNote(e.target.value)}
                      placeholder="Optional note..."
                    />
                  </label>
                </div>
              )}
            </div>

            {error && (
              <p className="error-msg" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                {error}
              </p>
            )}

            <div className="inv-modal-actions">
              <button type="button" className="btn-outline" onClick={() => setShowForm(false)}>
                CANCEL
              </button>
              <button type="button" className="qs-filter-btn" disabled={busy} onClick={() => void saveItem()}>
                {busy ? 'Saving…' : 'SAVE'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Adjust Inventory Modal */}
      {showAdjust && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAdjust(false);
          }}
        >
          <div className="modal inv-modal" role="dialog" aria-modal="true" aria-labelledby="inv-adj-title">
            <div className="inv-modal-head">
              <div>
                <h3 id="inv-adj-title">Adjust Inventory</h3>
                <p>Add or issue stock quantity against an existing stock item.</p>
              </div>
              <button
                type="button"
                className="inv-modal-close"
                onClick={() => setShowAdjust(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="inv-seg-tabs" role="tablist" aria-label="Adjustment direction">
              <button
                type="button"
                role="tab"
                aria-selected={adjType === 'IN'}
                className={`inv-seg-btn ${adjType === 'IN' ? 'active' : ''}`}
                onClick={() => setAdjType('IN')}
              >
                IN (RECEIVE STOCK)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={adjType === 'OUT'}
                className={`inv-seg-btn ${adjType === 'OUT' ? 'active' : ''}`}
                onClick={() => setAdjType('OUT')}
              >
                OUT (ISSUE STOCK)
              </button>
            </div>

            <div className="inv-form-grid">
              <div className="inv-field-full inv-field" ref={adjComboRef}>
                <label>
                  <span>
                    Stock Name<span className="inv-req">*</span>
                  </span>
                  <div className="inv-combo">
                    <input
                      value={adjSearch}
                      onFocus={() => setAdjDropdownOpen(true)}
                      onChange={(e) => {
                        setAdjSearch(e.target.value);
                        setAdjustItem(null);
                        setAdjDropdownOpen(true);
                      }}
                      placeholder="Select or search stock item..."
                    />
                    {adjDropdownOpen && (
                      <div className="inv-combo-menu">
                        {adjFilteredItems.length === 0 ? (
                          <div style={{ padding: '0.55rem 0.75rem', fontSize: '0.8rem', color: '#64748b' }}>
                            No matching stock items
                          </div>
                        ) : (
                          adjFilteredItems.map((it) => (
                            <button
                              key={it.id}
                              type="button"
                              className="inv-combo-item"
                              onClick={() => {
                                setAdjustItem(it);
                                setAdjSearch(it.name);
                                setAdjDropdownOpen(false);
                              }}
                            >
                              <span>{it.name}</span>
                              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                                Balance: {it.balance}
                              </span>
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
                  Quantity<span className="inv-req">*</span>
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={adjQty}
                  onChange={(e) => setAdjQty(e.target.value)}
                  placeholder="0"
                />
              </label>

              <label>
                <span>Notes</span>
                <input
                  value={adjNotes}
                  onChange={(e) => setAdjNotes(e.target.value)}
                  placeholder="Optional note..."
                />
              </label>
            </div>

            {adjustItem && (
              <p className="muted" style={{ margin: '0.65rem 0 0 0', fontSize: '0.8rem' }}>
                Selected: <strong>{adjustItem.name}</strong> &middot; Current Balance:{' '}
                <strong>{adjustItem.balance}</strong>
              </p>
            )}

            {error && (
              <p className="error-msg" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                {error}
              </p>
            )}

            <div className="inv-modal-actions">
              <button type="button" className="btn-outline" onClick={() => setShowAdjust(false)}>
                CANCEL
              </button>
              <button type="button" className="qs-filter-btn" disabled={busy} onClick={() => void saveAdjust()}>
                {busy ? 'Adjusting…' : 'ADJUST'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <Modal title="Delete Inventory Item">
          <p>
            Delete inventory item “{confirmDelete.name}”? Its transactions are deleted with it. This cannot be undone.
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
