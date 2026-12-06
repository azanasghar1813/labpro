// Test Prices (§3.19): Search Test, Panel dropdown, Export (real CSV
// download), inline-editable price with an Update button that enables
// only after the price changes, pagination 50 per page.
import { useEffect, useState } from 'react';
import { ApiError, api, downloadFile } from '../api';
import { Pagination, PageMessages } from './admin-common';

interface PriceRow {
  id: number; name: string; container?: string | null; specimen?: string | null;
  price: number; panelPrice: number | null; panelAuthorized: boolean;
}
interface Panel { id: number; name: string }

export default function TestPrices() {
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [q, setQ] = useState('');
  const [panels, setPanels] = useState<Panel[]>([]);
  const [panelId, setPanelId] = useState('');
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function load(p = page, ps = pageSize, query = q, panel = panelId) {
    setLoading(true);
    try {
      const d = await api.get<{ total: number; page: number; pages: number; tests: PriceRow[] }>(
        `/test-prices?q=${encodeURIComponent(query)}&panelId=${panel || ''}&page=${p}&pageSize=${ps}`,
      );
      setRows(d.tests); setTotal(d.total); setPages(d.pages); setPage(d.page);
      setEdits({});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load test prices.');
    } finally { setLoading(false); }
  }

  useEffect(() => {
    api.get<{ panels: Panel[] }>('/panels').then((d) => setPanels(d.panels)).catch(() => setPanels([]));
    void load(1, 50, '', '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function shownPrice(r: PriceRow): number {
    return panelId && r.panelPrice !== null ? r.panelPrice : r.price;
  }

  async function updatePrice(r: PriceRow) {
    if (panelId) {
      setError('Switch Panel to "Catalog prices (all panels)" to edit catalog prices, or use Panel Authorization for panel rates.');
      return;
    }
    const raw = edits[r.id];
    const price = Number(raw);
    if (raw === undefined || raw === '' || !Number.isFinite(price) || price < 0) {
      setError('Enter a valid price (0 or more).');
      return;
    }
    setBusyId(r.id); setError('');
    try {
      await api.put(`/test-prices/${r.id}`, { price });
      setToast('Test price updated successfully.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update the price.');
    } finally { setBusyId(null); }
  }

  async function exportCsv() {
    setError('');
    try {
      await downloadFile(`/test-prices/export?q=${encodeURIComponent(q)}&panelId=${panelId || ''}`, 'test-prices.csv');
      setToast('Price list downloaded as CSV.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Export failed.');
    }
  }

  return (
    <div>
      <h2>Test Prices</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-bar">
        <div className="filter-grid">
          <label>Search Test
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Test" />
          </label>
          <label>Panel
            <select value={panelId} onChange={(e) => setPanelId(e.target.value)}>
              <option value="">Catalog prices (all panels)</option>
              {panels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        </div>
        <div className="filter-actions">
          <button type="button" className="btn-outline" onClick={() => void load(1, pageSize, q, panelId)}>Search</button>
          <button type="button" className="btn-outline" onClick={() => void exportCsv()}>Export</button>
        </div>
        {panelId && <p className="muted small">Showing this panel&apos;s authorized prices where set (read-only here — use Panel Authorization to edit panel rates).</p>}
      </div>
      {loading ? <p>Loading test prices…</p> : rows.length === 0 ? <p>No tests found.</p> : (
        <>
          <table className="table">
            <thead><tr><th>Test Name</th><th>Container</th><th>Price</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const current = shownPrice(r);
                const edited = edits[r.id];
                const changed = edited !== undefined && edited !== '' && Number(edited) !== current;
                return (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{r.container || '—'}</td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={Boolean(panelId)}
                        value={edited === undefined ? String(current) : edited}
                        onChange={(e) => setEdits({ ...edits, [r.id]: e.target.value })}
                        aria-label={`Price for ${r.name}`}
                      />
                    </td>
                    <td>
                      <button type="button" className="btn-outline" disabled={Boolean(panelId) || !changed || busyId === r.id} onClick={() => void updatePrice(r)}>Update</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Pagination
            page={page} pages={pages} total={total} pageSize={pageSize}
            onPage={(p) => void load(p, pageSize, q, panelId)}
            onPageSize={(ps) => { setPageSize(ps); void load(1, ps, q, panelId); }}
          />
        </>
      )}
    </div>
  );
}
