// Shared filter bar for the clinical list screens (§3.3): Patient Name,
// Phone, Case ID, Date From/To, Collection Point, Panel, Status,
// Consultants, Test, Payment, Print, Verify. The WorkList variant
// (§3.9) uses a smaller set — Date From/To, Collection Point, Panel,
// Test, Status (ALL / Pending / Verification / Ready / Printed).
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Filters, Lookups } from '../clinical';
import { EMPTY_FILTERS } from '../clinical';

export type FilterVariant = 'full' | 'worklist';

let lookupsCache: Lookups | null = null;
let lookupsPromise: Promise<Lookups> | null = null;

export function useLookups() {
  const [lookups, setLookups] = useState<Lookups | null>(lookupsCache);
  const [error, setError] = useState('');
  useEffect(() => {
    if (lookupsCache) {
      setLookups(lookupsCache);
      return;
    }
    let cancelled = false;
    if (!lookupsPromise) {
      lookupsPromise = api.get<Lookups>('/lookups').then((d) => {
        lookupsCache = d;
        return d;
      }).catch((err) => {
        lookupsPromise = null;
        throw err;
      });
    }
    lookupsPromise
      .then((d) => { if (!cancelled) setLookups(d); })
      .catch(() => { if (!cancelled) setError('Could not load collection points, panels and consultants.'); });
    return () => { cancelled = true; };
  }, []);
  return { lookups, error };
}

interface Props {
  filters: Filters;
  onChange: (f: Filters) => void;
  onRefresh: () => void;
  variant?: FilterVariant;
  showFilters: boolean;
  onToggleFilters: () => void;
}

export default function CaseFilters({ filters, onChange, onRefresh, variant = 'full', showFilters, onToggleFilters }: Props) {
  const { lookups, error } = useLookups();
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });

  return (
    <div className="filter-bar">
      {error && <p className="error">{error}</p>}
      <div className="filter-actions">
        <button type="button" className="btn-outline" onClick={onToggleFilters}>
          {showFilters ? 'Hide Filters' : 'Show Filters'}
        </button>
        <button type="button" className="btn-outline" onClick={onRefresh}>Refresh</button>
        <button
          type="button"
          className="btn-outline"
          onClick={() => onChange({ ...EMPTY_FILTERS, status: 'ALL' })}
        >
          Clear Filters
        </button>
      </div>
      {showFilters && (
        <div className="filter-grid">
          {variant === 'full' && (
            <>
              <label>Patient Name<input value={filters.name} onChange={(e) => set({ name: e.target.value })} placeholder="Patient Name" /></label>
              <label>Phone<input value={filters.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="0300-0000000" /></label>
              <label>Case ID<input value={filters.caseId} onChange={(e) => set({ caseId: e.target.value })} placeholder="Case ID" /></label>
            </>
          )}
          <label>Date From<input type="date" value={filters.dateFrom} onChange={(e) => set({ dateFrom: e.target.value })} /></label>
          <label>Date To<input type="date" value={filters.dateTo} onChange={(e) => set({ dateTo: e.target.value })} /></label>
          <label>Collection Point
            <select value={filters.collectionPointId} onChange={(e) => set({ collectionPointId: e.target.value })}>
              <option value="">All</option>
              {lookups?.collectionPoints.map((cp) => <option key={cp.id} value={cp.id}>{cp.name}</option>)}
            </select>
          </label>
          <label>Panel
            <select value={filters.panelId} onChange={(e) => set({ panelId: e.target.value })}>
              <option value="">All</option>
              {lookups?.panels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Status
            <select value={filters.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="ALL">ALL</option>
              {variant === 'worklist' ? (
                <>
                  <option value="Pending">Pending</option>
                  <option value="Verification">Verification</option>
                  <option value="Ready">Ready</option>
                  <option value="Printed">Printed</option>
                </>
              ) : (
                <>
                  <option value="PENDING">PENDING</option>
                  <option value="READY">READY</option>
                  <option value="VERIFIED">VERIFIED</option>
                  <option value="PRINTED">PRINTED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </>
              )}
            </select>
          </label>
          {variant === 'full' && (
            <>
              <label>Consultants
                <select value={filters.consultantId} onChange={(e) => set({ consultantId: e.target.value })}>
                  <option value="">All</option>
                  {lookups?.consultants.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label>Payment
                <select value={filters.payment} onChange={(e) => set({ payment: e.target.value })}>
                  <option value="All">All</option>
                  <option value="Paid">Paid</option>
                  <option value="Unpaid">Unpaid</option>
                  <option value="Partially Paid">Partially Paid</option>
                </select>
              </label>
              <label>Print
                <select value={filters.print} onChange={(e) => set({ print: e.target.value })}>
                  <option value="All">All</option>
                  <option value="Printed">Printed</option>
                  <option value="Not Printed">Not Printed</option>
                </select>
              </label>
              <label>Verify
                <select value={filters.verify} onChange={(e) => set({ verify: e.target.value })}>
                  <option value="All">All</option>
                  <option value="Verified">Verified</option>
                  <option value="Unverified">Unverified</option>
                </select>
              </label>
            </>
          )}
          <label>Test
            <TestSelect value={filters.testId} onChange={(v) => set({ testId: v })} />
          </label>
        </div>
      )}
    </div>
  );
}

// Test dropdown: live search over the catalog (same source as the booking
// form's "Advance Search For Test").
export function TestSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [tests, setTests] = useState<{ id: number; name: string }[]>([]);
  useEffect(() => {
    api.get<{ tests: { id: number; name: string }[] }>('/tests/search?q=').then((d) => setTests(d.tests)).catch(() => setTests([]));
  }, []);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">All</option>
      {tests.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
  );
}
