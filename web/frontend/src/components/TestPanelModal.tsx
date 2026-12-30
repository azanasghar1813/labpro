import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { money } from '../clinical';

export interface CatalogTestItem {
  id: number;
  name: string;
  shortCode?: string | null;
  price: number;
  pattern: string;
  specimen?: string | null;
  container?: string | null;
  parameters?: string[];
  department?: string | null;
}

interface TestPanelModalProps {
  rates: Map<number,number>;
  packagePrices: Map<number,number>;
  initialQuery: string;
  lockedIds: Set<number>;
  selectedIds: Set<number>;
  onApply: (checkedTests: CatalogTestItem[]) => void;
  onClose: () => void;
}

function cbc(t: CatalogTestItem) {
  return ['cbc','complete blood count (cbc)','cbc (dengue)'].includes(t.name.toLowerCase());
}
export default function TestPanelModal({ rates, packagePrices, initialQuery, lockedIds, selectedIds, onApply, onClose }: TestPanelModalProps) {
  const [catalog, setCatalog] = useState<CatalogTestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState(initialQuery);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [checked, setChecked] = useState<Set<number>>(() => new Set(selectedIds));

  useEffect(() => {
    const opener = document.activeElement;
    let cancelled = false;
    api
      .get<{ tests: CatalogTestItem[] }>('/tests/search?all=1')
      .then((d) => { if (!cancelled) setCatalog(d.tests || []); })
      .catch(() => { if (!cancelled) setError('Could not load available tests.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; if (opener instanceof HTMLElement) opener.focus(); };
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const t of catalog) {
      if (t.department) set.add(t.department);
    }
    return ['ALL', ...Array.from(set).sort()];
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((t) => {
      if (deptFilter !== 'ALL' && (t.department || '') !== deptFilter) return false;
      if (!q) return true;
      return (
        String(t.id) === q || t.name.toLowerCase().includes(q)
        || (t.shortCode || '').toLowerCase().includes(q)
        || (t.department || '').toLowerCase().includes(q)
      );
    });
  }, [catalog, deptFilter, query]);

  const price = (t:CatalogTestItem) => packagePrices.get(t.id) ?? rates.get(t.id) ?? Number(t.price);
  const family = catalog.filter(cbc);
  const fixedCbc = family.some(t=>lockedIds.has(t.id));
  const chosen = catalog.filter(t=>checked.has(t.id));
  const missing = Array.from(selectedIds).some(id=>!catalog.some(t=>t.id===id));
  const blocked = loading || !!error || missing || chosen.filter(cbc).length>1 ||
    (!!initialQuery && !chosen.some(cbc));
  function toggleOne(id: number) {
    const isCbc = family.some(t=>t.id===id);
    if (lockedIds.has(id) || (isCbc && fixedCbc)) return;
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        if (isCbc) family.forEach(t=>next.delete(t.id));
        next.add(id);
      }
      return next;
    });
  }

  function handleApply() {
    if (blocked) return;
    onApply(chosen);
    onClose();
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Test Panel"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal modal-wide tpm-modal">
        <div className="tpm-head">
          <div>
            <h2 style={{ margin: 0 }}>{initialQuery ? 'Confirm CBC order' : 'Choose tests'}</h2>
            <p className="muted small" style={{ margin: '2px 0 0' }}>
              {initialQuery ? 'Match the exact order. Selecting another CBC replaces the previous choice.' : 'Review the sample and price. Package items are locked.'}
            </p>
          </div>
          <button type="button" className="btn-outline" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="tpm-toolbar">
          <div className="tpm-search-wrap">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by test name, code, or department…"
              autoFocus
            />
          </div>
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="tpm-dept-select">
            {departments.map((d) => (
              <option key={d} value={d}>{d === 'ALL' ? 'All Departments' : d}</option>
            ))}
          </select>
        </div>

        {missing && !loading && !error && <p role="alert">A selected test is unavailable. Review the booking before continuing.</p>}
        {error && <p className="error">{error}</p>}

        <div className="tpm-list-wrap">
          {loading ? (
            <p className="muted" style={{ padding: '1rem' }}>Loading available tests…</p>
          ) : filtered.length === 0 ? (
            <p className="muted" style={{ padding: '1rem' }}>No matching tests found.</p>
          ) : (
            <table className="table tpm-table">
              <thead>
                <tr>
                  <th style={{ width: 42 }}>Tick</th>
                  <th style={{ width: 90 }}>Code</th>
                  <th>Test Name</th>
                  <th>Department</th>
                  <th style={{ textAlign: 'right', width: 110 }}>Price</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const isTicked = checked.has(t.id);
                  return (
                    <tr
                      key={t.id}
                      className={isTicked ? 'tpm-row-checked' : ''}
                      onClick={() => toggleOne(t.id)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type={cbc(t) ? 'radio' : 'checkbox'}
                          disabled={lockedIds.has(t.id) || (fixedCbc && cbc(t))}
                          checked={isTicked}
                          onChange={() => toggleOne(t.id)}
                          aria-label={`Select ${t.name}`}
                        />
                      </td>
                      <td><span className="muted small">{t.shortCode || 'ID '+t.id}</span></td>
                      <td><strong>{t.name}</strong>
                        {t.specimen && <div className="muted">{t.specimen}{t.container && t.container!==t.specimen ? ' · '+t.container : ''}</div>}
                        {!!t.parameters?.length && <details onClick={e=>e.stopPropagation()}>
                          <summary>Included parameters ({t.parameters.length})</summary>
                          <p>{t.parameters.join(' · ')}</p>
                        </details>}
                      </td>
                      <td><span className="muted small">{t.department || '—'}</span></td>
                      <td style={{ textAlign: 'right' }}><strong>Rs {money(price(t))}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="tpm-footer">
          <div className="tpm-footer-left">
            <span className="status-pill pill-ok">{checked.size} selected · Rs {money(chosen.reduce((sum,t)=>sum+price(t),0))}</span>
            {checked.size > 0 && (
              <button type="button" className="btn-outline" onClick={() => {if(window.confirm('Clear individual tests?')) setChecked(new Set(lockedIds));}}>
                Clear All
              </button>
            )}
          </div>
          <div className="tpm-footer-right">
            <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
            <button type="button" className="btn-primary" disabled={blocked} onClick={handleApply}>
              Apply Selected ({checked.size})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
