// Panel Authorization (§3.20): select a panel, authorize tests at a
// price (per row or Authorize All), Copy Rate List / Delete Rate List,
// search by test name, Columns dropdown, pagination 50 per page.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, Pagination, PageMessages } from './admin-common';

interface AuthRow { id: number; name: string; catalogPrice: number; price: number; isAuthorized: boolean }
interface Panel { id: number; name: string }

export default function PanelAuthorization() {
  const [panels, setPanels] = useState<Panel[]>([]);
  const [panelId, setPanelId] = useState('');
  const [rows, setRows] = useState<AuthRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [q, setQ] = useState('');
  const [hasRateList, setHasRateList] = useState(false);
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [showPrice, setShowPrice] = useState(true);
  const [showCatalog, setShowCatalog] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copyTarget, setCopyTarget] = useState('');
  const [showCopy, setShowCopy] = useState(false);

  useEffect(() => {
    api.get<{ panels: Panel[] }>('/panels').then((d) => setPanels(d.panels)).catch(() => setPanels([]));
  }, []);

  async function load(p = page, ps = pageSize, query = q, panel = panelId) {
    if (!panel) { setRows([]); setTotal(0); setPages(1); return; }
    setLoading(true);
    try {
      const d = await api.get<{ total: number; page: number; pages: number; hasRateList: boolean; tests: AuthRow[] }>(
        `/panel-authorization?panelId=${panel}&q=${encodeURIComponent(query)}&page=${p}&pageSize=${ps}`,
      );
      setRows(d.tests); setTotal(d.total); setPages(d.pages); setPage(d.page);
      setHasRateList(d.hasRateList); setPrices({});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load panel authorization.');
    } finally { setLoading(false); }
  }

  useEffect(() => {
    if (panelId) void load(1, pageSize, '', panelId);
    else { setRows([]); setTotal(0); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelId]);

  async function authorize(r: AuthRow) {
    const raw = prices[r.id];
    const price = raw === undefined || raw === '' ? r.price : Number(raw);
    if (!Number.isFinite(price) || price < 0) { setError('Enter a valid price (0 or more).'); return; }
    setBusy(true); setError('');
    try {
      await api.post('/panel-authorization/authorize', { panelId: Number(panelId), testId: r.id, price });
      setToast(`"${r.name}" authorized at Rs ${price}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not authorize the test.');
    } finally { setBusy(false); }
  }

  async function authorizeAll() {
    if (!panelId) return;
    const mapped = rows.map((r) => ({
      testId: r.id,
      price: prices[r.id] === undefined || prices[r.id] === '' ? r.price : Number(prices[r.id]),
    }));
    const badPrice = mapped.find((m) => !Number.isFinite(m.price) || m.price < 0);
    if (badPrice) {
      setError('All panel prices must be 0 or more.');
      return;
    }
    setBusy(true); setError('');
    try {
      const d = await api.post<{ message: string; count: number }>('/panel-authorization/authorize-all', {
        panelId: Number(panelId), q,
        prices: mapped,
      });
      setToast(d.message);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not authorize all tests.');
    } finally { setBusy(false); }
  }

  async function deleteRateList() {
    if (!panelId) return;
    if (!window.confirm('Delete this panel\'s entire rate list?')) return;
    setBusy(true); setError('');
    try {
      const d = await api.delete<{ message: string }>(`/panel-authorization/rate-list/${panelId}`);
      setToast(d.message);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the rate list.');
    } finally { setBusy(false); }
  }

  async function copyRateList() {
    if (!panelId || !copyTarget) return;
    setBusy(true); setError('');
    try {
      const d = await api.post<{ message: string }>('/panel-authorization/copy-rate-list', { fromPanelId: Number(panelId), toPanelId: Number(copyTarget) });
      setToast(d.message);
      setShowCopy(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not copy the rate list.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Panel Authorization</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-bar">
        <div className="filter-grid">
          <label>Select Panel
            <select value={panelId} onChange={(e) => setPanelId(e.target.value)}>
              <option value="">Select a panel</option>
              {panels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Search by test name…
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by test name…" disabled={!panelId} />
          </label>
          <label>Columns
            <select value={showPrice && showCatalog ? 'all' : showPrice ? 'price' : 'catalog'} onChange={(e) => {
              const v = e.target.value;
              setShowPrice(v === 'all' || v === 'price');
              setShowCatalog(v === 'all' || v === 'catalog');
            }}>
              <option value="all">Test Name, Catalog Price, Price</option>
              <option value="price">Test Name, Price</option>
              <option value="catalog">Test Name, Catalog Price</option>
            </select>
          </label>
        </div>
        <div className="filter-actions">
          <button type="button" className="btn-outline" disabled={!panelId} onClick={() => void load(1, pageSize, q, panelId)}>Search</button>
          <button type="button" className="btn-primary" disabled={!panelId || busy} onClick={() => void authorizeAll()}>Authorize All</button>
          <button type="button" className="btn-outline" disabled={!panelId || !hasRateList} onClick={() => setShowCopy(true)}>Copy Rate List</button>
          <button type="button" className="btn-outline" disabled={!panelId || !hasRateList || busy} onClick={() => void deleteRateList()}>Delete Rate List</button>
        </div>
      </div>
      {!panelId ? (
        <p>Select a panel to view authorized tests.</p>
      ) : loading ? <p>Loading tests…</p> : rows.length === 0 ? <p>No tests found.</p> : (
        <>
          <table className="table">
            <thead><tr><th>Test Name</th>{showCatalog && <th>Catalog Price</th>}{showPrice && <th>Price</th>}<th>Action</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  {showCatalog && <td>{r.catalogPrice}</td>}
                  {showPrice && (
                    <td>
                      <input
                        type="number" min={0} step="0.01"
                        value={prices[r.id] === undefined ? String(r.price) : prices[r.id]}
                        onChange={(e) => setPrices({ ...prices, [r.id]: e.target.value })}
                        aria-label={`Price for ${r.name}`}
                      />
                    </td>
                  )}
                  <td>
                    <button type="button" className="btn-outline" disabled={!panelId || busy} onClick={() => void authorize(r)}>
                      {r.isAuthorized ? 'Authorized ✓' : 'Authorize'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination
            page={page} pages={pages} total={total} pageSize={pageSize}
            onPage={(p) => void load(p, pageSize, q, panelId)}
            onPageSize={(ps) => { setPageSize(ps); void load(1, ps, q, panelId); }}
          />
        </>
      )}
      {showCopy && (
        <Modal title="Copy Rate List">
          <label>Copy this panel&apos;s rate list to
            <select value={copyTarget} onChange={(e) => setCopyTarget(e.target.value)}>
              <option value="">Select a panel</option>
              {panels.filter((p) => String(p.id) !== panelId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={!copyTarget || busy} onClick={() => void copyRateList()}>Copy</button>
            <button type="button" className="btn-outline" onClick={() => setShowCopy(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
