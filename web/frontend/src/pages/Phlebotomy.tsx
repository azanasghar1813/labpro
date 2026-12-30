// Phlebotomy (§3.4): when the lab's Enable Phlebotomy toggle (Lab Setting)
// is OFF, this screen shows a clear disabled notice with a quick Enable button.
// When ON, it lists home-sample cases awaiting collection; Mark Collected
// records the collection (tests become Collected = Yes everywhere).
import { useEffect, useMemo, useState } from 'react';
import { ApiError, api } from '../api';
import { PageMessages } from './admin-common';

interface PhlebCase {
  id: number;
  samples: {id:number;name:string;state:string;specimen:string;container:string;last?:{sampleId:string;reason:string}}[];
  caseId: string;
  createdAt: string;
  status: string;
  patientName: string;
  phone: string | null;
  address: string | null;
  homeSampleAddress: string | null;
  collectionPoint: string | null;
  uncollectedTests: number;
  totalTests: number;
  collected: boolean;
  collectedAt: string | null;
  collectedBy: string | null;
}

interface CollectionPoint {
  id: number;
  name: string;
}

export default function Phlebotomy() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [cases, setCases] = useState<PhlebCase[]>([]);
  const [cps, setCps] = useState<CollectionPoint[]>([]);
  const [cpId, setCpId] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const q = cpId ? `?collectionPointId=${cpId}` : '';
      const d = await api.get<{
        enabled: boolean;
        message?: string;
        cases: PhlebCase[];
        collectionPoints?: CollectionPoint[];
      }>(`/phlebotomy${q}`);
      setEnabled(d.enabled);
      setCases(d.cases || []);
      if (d.collectionPoints) setCps(d.collectionPoints);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load phlebotomy data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [cpId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function enablePhlebotomy() {
    setBusy(true);
    setError('');
    try {
      await api.put('/lab-settings/full', { enable_phlebotomy: true });
      setToast('Phlebotomy enabled for this lab.');
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not enable Phlebotomy. You can enable it in Admin → Lab Setting.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function collect(c: PhlebCase, line:PhlebCase['samples'][number], action:string) {
    const reason = action==='REJECTED' ? window.prompt('Reason for rejection')?.trim() : '';
    if (action==='REJECTED' && !reason) return;
    if (!window.confirm(`${c.patientName} / ${c.caseId} / ${line.name} - confirm ${action.toLowerCase()}?`)) return;
    setBusy(true);
    setError('');
    try {
      const d = await api.post<{ message: string }>(`/phlebotomy/${encodeURIComponent(c.caseId)}/collect`, {lineId:line.id,action,reason});
      setToast(d.message);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark the sample collected.');
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const t = searchQ.trim().toLowerCase();
    if (!t) return cases;
    return cases.filter((c) => {
      return (
        c.caseId.toLowerCase().includes(t) ||
        c.patientName.toLowerCase().includes(t) ||
        (c.phone || '').toLowerCase().includes(t) ||
        (c.collectionPoint || '').toLowerCase().includes(t) ||
        (c.homeSampleAddress || c.address || '').toLowerCase().includes(t)
      );
    });
  }, [cases, searchQ]);

  const pending = cases.filter((c) => !c.collected);
  const done = cases.filter((c) => c.collected);

  if (loading) {
    return (
      <div className="sr-page">
        <div className="sr-card">
          <h2 className="qs-heading">Phlebotomy</h2>
          <p className="muted">Loading…</p>
        </div>
      </div>
    );
  }

  if (enabled === false) {
    return (
      <div className="sr-page">
        <div className="sr-card">
          <div className="qs-header-row">
            <div>
              <h2 className="qs-heading">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2" aria-hidden="true">
                  <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
                </svg>
                Phlebotomy
              </h2>
              <p className="inv-subtitle">Sample collection tracking and verification.</p>
            </div>
          </div>
          <PageMessages toast={toast} error={error} />
          <div className="ar-empty-box" style={{ padding: '2.5rem 1.5rem' }}>
            <p style={{ margin: '0 0 0.5rem 0', fontWeight: 700, fontSize: '1rem' }}>
              Phlebotomy is disabled for this lab
            </p>
            <p className="muted" style={{ margin: '0 0 1.15rem 0' }}>
              Enable it in <strong>Admin → Lab Setting</strong> (“Enable Phlebotomy”) or click the button below to turn it on now.
            </p>
            <button type="button" className="qs-filter-btn" disabled={busy} onClick={() => void enablePhlebotomy()}>
              {busy ? 'Enabling…' : 'Enable Phlebotomy Now'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sr-page">
      <div className="sr-card">
        <div className="qs-header-row">
          <div>
            <h2 className="qs-heading">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2" aria-hidden="true">
                <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
              </svg>
              Phlebotomy
            </h2>
            <p className="inv-subtitle">Lab and home samples awaiting collection and completed records.</p>
          </div>
          <div className="qs-header-actions">
            <button type="button" className="btn-outline" onClick={() => void load()}>
              ↻ Refresh
            </button>
          </div>
        </div>

        <div className="exp-summary-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#fffbeb', color: '#d97706' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Awaiting Collection</div>
              <div className="exp-kpi-val">{pending.length}</div>
            </div>
          </div>

          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Collected</div>
              <div className="exp-kpi-val">{done.length}</div>
            </div>
          </div>

          <div className="exp-kpi-card">
            <div className="exp-kpi-icon" style={{ background: '#eef2ff', color: '#4f46e5' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
              </svg>
            </div>
            <div>
              <div className="exp-kpi-label">Total orders</div>
              <div className="exp-kpi-val">{cases.length}</div>
            </div>
          </div>
        </div>

        <PageMessages toast={toast} error={error} />

        <div className="qs-toolbar">
          <div className="qs-toolbar-left">
            <input
              className="qs-input"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search case, patient, phone, address..."
              aria-label="Search phlebotomy cases"
            />
            <select
              className="qs-input"
              style={{ width: 'auto', minWidth: 180 }}
              value={cpId}
              onChange={(e) => setCpId(e.target.value)}
              aria-label="Filter by collection point"
            >
              <option value="">All Collection Points</option>
              {cps.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <span className="qs-count">
              {filtered.length} of {cases.length}
            </span>
          </div>
        </div>

        <div className="qs-table-card">
          <div className="qs-table-scroll">
            <table className="qs-table">
              <thead>
                <tr>
                  <th>CASE ID</th>
                  <th>DATE &amp; TIME</th>
                  <th>PATIENT</th>
                  <th>PHONE</th>
                  <th>COLLECTION POINT</th>
                  <th>HOME ADDRESS</th>
                  <th>TESTS</th>
                  <th>STATUS</th>
                  <th style={{ textAlign: 'center' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="qs-empty">
                      <div className="qs-empty-inner">No sample collections found.</div>
                    </td>
                  </tr>
                ) : (
                  filtered.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.caseId}</strong></td>
                      <td>{new Date(c.createdAt).toLocaleString()}</td>
                      <td>{c.patientName}</td>
                      <td>{c.phone || '—'}</td>
                      <td>{c.collectionPoint || '—'}</td>
                      <td>{c.homeSampleAddress || c.address || '—'}</td>
                      <td>{c.totalTests - c.uncollectedTests} / {c.totalTests} collected</td>
                      <td>
                        {c.collected ? (
                          <span className="status-pill pill-ok">
                            Collected{c.collectedBy ? ` by ${c.collectedBy}` : ''}
                          </span>
                        ) : (
                          <span className="status-pill pill-warn">Awaiting collection</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {c.samples.map(line=><div key={line.id} className="sample-note">
                          <div><strong>{line.name}</strong> / {line.specimen} / {line.state}
                            {line.last && <small style={{display:'block'}}>{line.last.sampleId} {line.last.reason}</small>}
                          </div>
                          {c.status==='PENDING' && <>
                            {['WAITING','REJECTED'].includes(line.state) &&
                              <button disabled={busy} onClick={()=>void collect(c,line,'COLLECTED')}>{line.state==='WAITING'?'Collect':'Recollect'}</button>}
                            {line.state==='COLLECTED' && <button disabled={busy} onClick={()=>void collect(c,line,'RECEIVED')}>Receive</button>}
                            {['COLLECTED','RECEIVED'].includes(line.state) && <button disabled={busy} onClick={()=>void collect(c,line,'REJECTED')}>Reject</button>}
                          </>}
                        </div>)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
