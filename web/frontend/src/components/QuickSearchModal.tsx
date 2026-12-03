import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../api';
import { EMPTY_FILTERS, filtersToQuery, fmtDateTime, money, type CaseRow, type Filters } from '../clinical';
import CaseFilters from './CaseFilters';
import SummaryModal from './SummaryModal';

interface Props {
  onClose: () => void;
}

const OPTIONAL_COLS = [
  { key: 'discount', label: 'Disc.' },
  { key: 'net', label: 'Net' },
  { key: 'duePaid', label: 'Due Paid' },
] as const;

export default function QuickSearchModal({ onClose }: Props) {
  const navigate = useNavigate();
  const [quick, setQuick] = useState('');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showCols, setShowCols] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>({
    discount: true,
    net: true,
    duePaid: true,
  });
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const load = useCallback(async (qText: string, f: Filters) => {
    setLoading(true);
    setError('');
    try {
      const merged: Filters = { ...f, quick: qText.trim() };
      const qs = filtersToQuery(merged);
      const d = await api.get<{ total: number; cases: CaseRow[] }>(`/cases${qs ? `?${qs}` : ''}`);
      setCases(d.cases);
      setPage(1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(quick, filters), 250);
    return () => clearTimeout(t);
  }, [quick, filters, load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const total = cases.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return cases.slice(start, start + pageSize);
  }, [cases, safePage, pageSize]);

  const startIdx = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(safePage * pageSize, total);

  const toggleCol = (key: string) => {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="qs-title" onClick={onClose}>
      <div className="modal qs-modal" onClick={(e) => e.stopPropagation()}>
        <div className="qs-top">
          <div className="qs-top-title" id="qs-title">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <span>Quick Search</span>
          </div>
          <button type="button" className="qs-close" onClick={onClose} aria-label="Close Quick Search">×</button>
        </div>

        <div className="qs-body">
          <div className="qs-header-row">
            <div className="qs-heading">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <h3>Search Records</h3>
            </div>
            <div className="qs-header-actions">
              <button type="button" className="btn-outline" onClick={() => setShowSummary(true)}>
                Summary
              </button>
              <button
                type="button"
                className="btn-primary qs-filter-btn"
                onClick={() => setShowFilters((s) => !s)}
              >
                {showFilters ? 'Hide Filters' : 'Show Filters'}
              </button>
            </div>
          </div>

          {showFilters && (
            <CaseFilters
              filters={filters}
              onChange={(next) => setFilters({ ...next, quick: '' })}
              onRefresh={() => void load(quick, filters)}
              showFilters={showFilters}
              onToggleFilters={() => setShowFilters((s) => !s)}
            />
          )}

          <div className="qs-toolbar">
            <div className="qs-toolbar-left">
              <input
                type="search"
                className="qs-input"
                value={quick}
                onChange={(e) => setQuick(e.target.value)}
                placeholder="Search by name, phone, MRN, or case ID…"
                autoFocus
              />
              <span className="qs-count">
                {loading ? 'Searching…' : `${startIdx}-${endIdx} of ${total}`}
              </span>
            </div>
            <div className="qs-cols-wrap">
              <button
                type="button"
                className="btn-outline"
                onClick={() => setShowCols((s) => !s)}
              >
                Columns ▾
              </button>
              {showCols && (
                <div className="qs-cols-menu">
                  {OPTIONAL_COLS.map((c) => (
                    <label key={c.key} className="qs-col-item">
                      <input
                        type="checkbox"
                        checked={!!visibleCols[c.key]}
                        onChange={() => toggleCol(c.key)}
                      />
                      <span>{c.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          {error && <p className="error-box error">{error}</p>}

          <div className="qs-table-card">
            <div className="qs-table-scroll">
              <table className="qs-table">
                <thead>
                  <tr>
                    <th>CASE ID / MRN</th>
                    <th>NAME / AGE</th>
                    <th>PHONE</th>
                    <th>DATE</th>
                    <th>TOTAL</th>
                    {visibleCols.discount && <th>DISC.</th>}
                    {visibleCols.net && <th>NET</th>}
                    <th>PAID</th>
                    {visibleCols.duePaid && <th>DUE PAID</th>}
                    <th>DUES</th>
                    <th>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr>
                      <td colSpan={8 + (visibleCols.discount ? 1 : 0) + (visibleCols.net ? 1 : 0) + (visibleCols.duePaid ? 1 : 0)} className="qs-empty">
                        <div className="qs-empty-inner">
                          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
                            <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z" />
                          </svg>
                          <span>{loading ? 'Loading records…' : 'No records found'}</span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paged.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.case_id}</strong>
                          <div className="muted small">MRN {c.mrn}</div>
                        </td>
                        <td>
                          <strong>{c.full_name}</strong>
                          <div className="muted small">{c.age ? `${c.age}${c.age_unit || 'Y'}` : '—'} {c.gender || ''}</div>
                        </td>
                        <td>{c.phone || '—'}</td>
                        <td>{fmtDateTime(c.created_at)}</td>
                        <td>{money(c.total)}</td>
                        {visibleCols.discount && <td>{money(c.discount_amount)}</td>}
                        {visibleCols.net && <td>{money(c.net)}</td>}
                        <td>{money(Number(c.paid) + Number(c.due_paid))}</td>
                        {visibleCols.duePaid && <td>{money(c.due_paid)}</td>}
                        <td>{money(c.balance)}</td>
                        <td>
                          <span className="action-buttons">
                            <button
                              type="button"
                              className="btn-outline"
                              onClick={() => {
                                onClose();
                                navigate(`/search?quick=${encodeURIComponent(c.case_id)}`);
                              }}
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              className="btn-outline"
                              onClick={() => {
                                onClose();
                                navigate(`/reception/patient-booking?caseId=${encodeURIComponent(c.case_id)}`);
                              }}
                            >
                              Edit
                            </button>
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="qs-footer">
              <span className="muted small">Showing {pageSize} records per page</span>
              <div className="qs-pager">
                <button
                  type="button"
                  className="btn-outline"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  ‹ Prev
                </button>
                <span className="qs-page-num">{safePage} / {totalPages}</span>
                <button
                  type="button"
                  className="btn-outline"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next ›
                </button>
                <select
                  aria-label="Records per page"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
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
      </div>

      {showSummary && <SummaryModal onClose={() => setShowSummary(false)} />}
    </div>
  );
}
