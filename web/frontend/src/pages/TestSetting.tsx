// Test Setting (§3.25): Search Test, Department filter, Status filter,
// Add Test, "Show parameters for Collection tests" toggle; table with
// ACTIVE toggle and Edit. Add/Edit modal with every §3.25 field —
// reference ranges (Male/Female), flags, result template, test options
// and a rich-text Test Description — plus sub-test/parameter management
// for Collection-pattern tests.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import RichTextEditor from '../components/RichTextEditor';
import { Modal, Pagination, PageMessages } from './admin-common';

const PATTERNS = ['Single', 'Collection', 'Elisa', 'PCR', 'Misc', 'XRay', 'Histo', 'Micro', 'Widal'];

interface TestRow {
  id: number; name: string; shortCode?: string | null; price: number; specimen?: string | null;
  pattern: string; isActive: boolean; department?: string | null;
}
interface SubTest {
  id?: number; name: string; units: string; displayNumber: number;
  refMin: string; refMax: string; refMinFemale: string; refMaxFemale: string;
  minCritical: string; maxCritical: string; printable: boolean;
}

interface FormState {
  name: string; shortCode: string; reportHeading: string; departmentId: string;
  dueHours: string; pattern: string; price: string; specimen: string; container: string;
  isActive: boolean; isSpecial: boolean; isSemiSpecial: boolean; isOutSource: boolean;
  resultTemplate: string; testOptions: string; description: string;
  refMin: string; refMax: string; refMinFemale: string; refMaxFemale: string;
  minCritical: string; maxCritical: string; refUnits: string; printable: boolean;
}

const EMPTY_FORM: FormState = {
  name: '', shortCode: '', reportHeading: '', departmentId: '', dueHours: '',
  pattern: 'Single', price: '', specimen: '', container: '',
  isActive: true, isSpecial: false, isSemiSpecial: false, isOutSource: false,
  resultTemplate: '1', testOptions: '', description: '',
  refMin: '', refMax: '', refMinFemale: '', refMaxFemale: '',
  minCritical: '', maxCritical: '', refUnits: '', printable: true,
};

function numOrEmpty(v: number | null | undefined): string {
  return v === null || v === undefined ? '' : String(v);
}

export default function TestSetting() {
  const [rows, setRows] = useState<TestRow[]>([]);
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [status, setStatus] = useState('');
  const [showParams, setShowParams] = useState(false);
  const [paramCounts, setParamCounts] = useState<Record<number, number>>({});
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [subTests, setSubTests] = useState<SubTest[]>([]);
  const [newSub, setNewSub] = useState({ name: '', units: '' });

  async function load(p = page, ps = pageSize, query = q, d = dept, s = status) {
    setLoading(true);
    try {
      const data = await api.get<{ total: number; page: number; pages: number; departments: { id: number; name: string }[]; tests: TestRow[] }>(
        `/test-setting?q=${encodeURIComponent(query)}&department=${encodeURIComponent(d)}&status=${s}&page=${p}&pageSize=${ps}`,
      );
      setRows(data.tests); setTotal(data.total); setPages(data.pages); setPage(data.page);
      setDepartments(data.departments);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load tests.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(1, 50, '', '', ''); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function toggleActive(t: TestRow) {
    setError('');
    try {
      await api.put(`/test-setting/${t.id}/active`, { isActive: !t.isActive });
      setToast(`"${t.name}" ${!t.isActive ? 'activated' : 'deactivated'}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the test status.');
    }
  }

  function openAdd() {
    setEditingId(null); setForm(EMPTY_FORM); setSubTests([]);
    setShowModal(true); setError(''); setToast('');
  }

  async function openEdit(t: TestRow) {
    setError(''); setToast('');
    try {
      const d = await api.get<{ test: Record<string, unknown>; subTests: { id: number; name: string; units?: string | null; displayNumber: number; refMin?: number | null; refMax?: number | null; refMinFemale?: number | null; refMaxFemale?: number | null; minCritical?: number | null; maxCritical?: number | null; printable: boolean }[] }>(`/test-setting/${t.id}`);
      const tt = d.test as Record<string, unknown>;
      setEditingId(t.id);
      setForm({
        name: String(tt.name ?? ''), shortCode: String(tt.shortCode ?? ''), reportHeading: String(tt.reportHeading ?? ''),
        departmentId: tt.departmentId ? String(tt.departmentId) : '', dueHours: numOrEmpty(tt.dueHours as number | null),
        pattern: String(tt.pattern ?? 'Single'), price: numOrEmpty(tt.price as number | null),
        specimen: String(tt.specimen ?? ''), container: String(tt.container ?? ''),
        isActive: tt.isActive !== false, isSpecial: tt.isSpecial === true, isSemiSpecial: tt.isSemiSpecial === true,
        isOutSource: tt.isOutSource === true, resultTemplate: String(tt.resultTemplate ?? 1),
        testOptions: String(tt.testOptions ?? ''), description: String(tt.description ?? ''),
        refMin: numOrEmpty(tt.refMin as number | null), refMax: numOrEmpty(tt.refMax as number | null),
        refMinFemale: numOrEmpty(tt.refMinFemale as number | null), refMaxFemale: numOrEmpty(tt.refMaxFemale as number | null),
        minCritical: numOrEmpty(tt.minCritical as number | null), maxCritical: numOrEmpty(tt.maxCritical as number | null),
        refUnits: String(tt.refUnits ?? ''), printable: tt.printable !== false,
      });
      setSubTests(d.subTests.map((s) => ({
        id: s.id, name: s.name, units: s.units || '', displayNumber: s.displayNumber,
        refMin: numOrEmpty(s.refMin), refMax: numOrEmpty(s.refMax),
        refMinFemale: numOrEmpty(s.refMinFemale), refMaxFemale: numOrEmpty(s.refMaxFemale),
        minCritical: numOrEmpty(s.minCritical), maxCritical: numOrEmpty(s.maxCritical),
        printable: s.printable,
      })));
      setShowModal(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the test.');
    }
  }

  function bodyFromForm() {
    const n = (v: string) => (v.trim() === '' ? null : Number(v));
    return {
      name: form.name.trim(), shortCode: form.shortCode.trim() || undefined,
      reportHeading: form.reportHeading.trim() || undefined,
      departmentId: form.departmentId ? Number(form.departmentId) : undefined,
      dueHours: form.dueHours.trim() === '' ? undefined : Number(form.dueHours),
      pattern: form.pattern, price: Number(form.price),
      specimen: form.specimen.trim() || undefined, container: form.container.trim() || undefined,
      isActive: form.isActive, isSpecial: form.isSpecial, isSemiSpecial: form.isSemiSpecial,
      isOutSource: form.isOutSource, resultTemplate: Number(form.resultTemplate),
      testOptions: form.testOptions.trim() || undefined, description: form.description || undefined,
      refMin: n(form.refMin), refMax: n(form.refMax),
      refMinFemale: n(form.refMinFemale), refMaxFemale: n(form.refMaxFemale),
      minCritical: n(form.minCritical), maxCritical: n(form.maxCritical),
      refUnits: form.refUnits.trim() || undefined, printable: form.printable,
    };
  }

  async function save() {
    if (!form.name.trim()) { setError('Test Name is required.'); return; }
    if (form.price.trim() === '' || Number.isNaN(Number(form.price)) || Number(form.price) < 0) {
      setError('Charges are required and must be 0 or more.'); return;
    }
    if (!form.departmentId) { setError('Department is required.'); return; }
    setBusy(true); setError('');
    try {
      let id = editingId;
      if (editingId) {
        await api.put(`/test-setting/${editingId}`, bodyFromForm());
        setToast('Test saved successfully.');
      } else {
        const d = await api.post<{ message: string; id: number }>('/test-setting', bodyFromForm());
        id = d.id;
        setToast('Test saved successfully.');
      }
      // Sub-tests added while creating a Collection test are saved now.
      if (id && form.pattern === 'Collection') {
        for (const st of subTests.filter((s) => !s.id)) {
          await api.post(`/test-setting/${id}/sub-tests`, {
            name: st.name, units: st.units || undefined, displayNumber: st.displayNumber,
            refMin: st.refMin === '' ? null : Number(st.refMin), refMax: st.refMax === '' ? null : Number(st.refMax),
          });
        }
      }
      setShowModal(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the test.');
    } finally { setBusy(false); }
  }

  async function addSubTest() {
    if (!newSub.name.trim()) { setError('Parameter name is required.'); return; }
    const nextDisplay = (subTests.length > 0 ? Math.max(...subTests.map((s) => s.displayNumber)) : 0) + 1;
    if (editingId) {
      setError('');
      try {
        const d = await api.post<{ id: number; displayNumber: number }>(`/test-setting/${editingId}/sub-tests`, { name: newSub.name.trim(), units: newSub.units.trim() || undefined });
        setSubTests([...subTests, { name: newSub.name.trim(), units: newSub.units.trim(), displayNumber: d.displayNumber, refMin: '', refMax: '', refMinFemale: '', refMaxFemale: '', minCritical: '', maxCritical: '', printable: true, id: d.id }]);
        setNewSub({ name: '', units: '' });
        setToast('Parameter added successfully.');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not add the parameter.');
      }
      return;
    }
    setSubTests([...subTests, { name: newSub.name.trim(), units: newSub.units.trim(), displayNumber: nextDisplay, refMin: '', refMax: '', refMinFemale: '', refMaxFemale: '', minCritical: '', maxCritical: '', printable: true }]);
    setNewSub({ name: '', units: '' });
  }

  async function removeSubTest(st: SubTest) {
    if (st.id && editingId) {
      setError('');
      try {
        await api.delete(`/test-setting/${editingId}/sub-tests/${st.id}`);
        setSubTests(subTests.filter((s) => s.id !== st.id));
        setToast('Parameter deleted successfully.');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not delete the parameter.');
      }
      return;
    }
    setSubTests(subTests.filter((s) => s !== st));
  }

  async function moveSubTest(st: SubTest, dir: -1 | 1) {
    if (!st.id || !editingId) return;
    const sorted = [...subTests].sort((a, b) => a.displayNumber - b.displayNumber);
    const idx = sorted.findIndex((s) => s.id === st.id);
    const other = sorted[idx + dir];
    if (!other || !other.id) return;
    setError('');
    try {
      // Swap display numbers via a temporary free number (unique constraint).
      await api.put(`/test-setting/${editingId}/sub-tests/${st.id}`, { displayNumber: 99999 });
      await api.put(`/test-setting/${editingId}/sub-tests/${other.id}`, { displayNumber: st.displayNumber });
      await api.put(`/test-setting/${editingId}/sub-tests/${st.id}`, { displayNumber: other.displayNumber });
      const d = await api.get<{ subTests: { id: number; name: string; units?: string | null; displayNumber: number; refMin?: number | null; refMax?: number | null; refMinFemale?: number | null; refMaxFemale?: number | null; minCritical?: number | null; maxCritical?: number | null; printable: boolean }[] }>(`/test-setting/${editingId}`);
      setSubTests(d.subTests.map((s) => ({
        id: s.id, name: s.name, units: s.units || '', displayNumber: s.displayNumber,
        refMin: numOrEmpty(s.refMin), refMax: numOrEmpty(s.refMax),
        refMinFemale: numOrEmpty(s.refMinFemale), refMaxFemale: numOrEmpty(s.refMaxFemale),
        minCritical: numOrEmpty(s.minCritical), maxCritical: numOrEmpty(s.maxCritical),
        printable: s.printable,
      })));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reorder the parameter.');
    }
  }

  async function toggleShowParams() {
    const next = !showParams;
    setShowParams(next);
    if (next) {
      const counts: Record<number, number> = {};
      for (const t of rows.filter((r) => r.pattern === 'Collection')) {
        try {
          const d = await api.get<{ subTests: unknown[] }>(`/test-setting/${t.id}`);
          counts[t.id] = d.subTests.length;
        } catch { counts[t.id] = 0; }
      }
      setParamCounts(counts);
    }
  }

  const setF = (patch: Partial<FormState>) => setForm({ ...form, ...patch });

  return (
    <div>
      <h2>Test Setting</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-bar">
        <div className="filter-grid">
          <label>Search Test
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Test" />
          </label>
          <label>Department
            <select value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">All Departments</option>
              {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
            </select>
          </label>
          <label>Status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        </div>
        <div className="filter-actions">
          <button type="button" className="btn-outline" onClick={() => void load(1, pageSize, q, dept, status)}>Search</button>
          <button type="button" className="btn-primary" onClick={openAdd}>Add Test</button>
          <label className="checkbox-row">
            <input type="checkbox" checked={showParams} onChange={() => void toggleShowParams()} />
            Show parameters for Collection tests
          </label>
        </div>
      </div>
      {loading ? <p>Loading tests…</p> : rows.length === 0 ? <p>No tests found.</p> : (
        <>
          <table className="table">
            <thead><tr><th>Test Name</th><th>Short Code</th><th>Active</th><th>Price</th><th>Specimen</th><th>Test Pattern</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td>{t.name}{showParams && t.pattern === 'Collection' && paramCounts[t.id] !== undefined ? ` (${paramCounts[t.id]} parameters)` : ''}</td>
                  <td>{t.shortCode || '—'}</td>
                  <td>
                    <label className="checkbox-row">
                      <input type="checkbox" checked={t.isActive} onChange={() => void toggleActive(t)} />
                      {t.isActive ? 'Yes' : 'No'}
                    </label>
                  </td>
                  <td>{t.price}</td>
                  <td>{t.specimen || '—'}</td>
                  <td>{t.pattern}</td>
                  <td><button type="button" className="btn-outline" onClick={() => void openEdit(t)}>Edit test</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination
            page={page} pages={pages} total={total} pageSize={pageSize}
            onPage={(p) => void load(p, pageSize, q, dept, status)}
            onPageSize={(ps) => { setPageSize(ps); void load(1, ps, q, dept, status); }}
          />
        </>
      )}

      {showModal && (
        <Modal title={editingId ? `Edit Test — ${form.name}` : 'Add Test'} wide>
          <div className="form-grid">
            <label>Department*
              <select value={form.departmentId} onChange={(e) => setF({ departmentId: e.target.value })}>
                <option value="">Select department</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label>Report Heading
              <input value={form.reportHeading} onChange={(e) => setF({ reportHeading: e.target.value })} placeholder="Report Heading" />
            </label>
            <label>Short Code
              <input value={form.shortCode} onChange={(e) => setF({ shortCode: e.target.value })} placeholder="Short Code" />
            </label>
            <label>Due (hours)
              <input type="number" min={0} value={form.dueHours} onChange={(e) => setF({ dueHours: e.target.value })} placeholder="Due" />
            </label>
            <label>Test Name*
              <input value={form.name} onChange={(e) => setF({ name: e.target.value })} placeholder="Test Name" />
            </label>
            <label>Pattern
              <select value={form.pattern} onChange={(e) => setF({ pattern: e.target.value })}>
                {PATTERNS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label>Charges*
              <input type="number" min={0} step="0.01" value={form.price} onChange={(e) => setF({ price: e.target.value })} placeholder="Charges" />
            </label>
            <label>Specimen
              <input value={form.specimen} onChange={(e) => setF({ specimen: e.target.value })} placeholder="Specimen" />
            </label>
            <label>Container
              <input value={form.container} onChange={(e) => setF({ container: e.target.value })} placeholder="Container" />
            </label>
            <label>Result Template
              <select value={form.resultTemplate} onChange={(e) => setF({ resultTemplate: e.target.value })}>
                <option value="1">1 — Standard</option>
                <option value="2">2 — Range Chart</option>
              </select>
            </label>
            <label>Test Options
              <input value={form.testOptions} onChange={(e) => setF({ testOptions: e.target.value })} placeholder="Test Options (comma separated)" />
            </label>
            <label>Units
              <input value={form.refUnits} onChange={(e) => setF({ refUnits: e.target.value })} placeholder="Units" />
            </label>
          </div>
          <div className="form-grid">
            <label className="checkbox-row"><input type="checkbox" checked={form.isActive} onChange={(e) => setF({ isActive: e.target.checked })} /> Active</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.isSpecial} onChange={(e) => setF({ isSpecial: e.target.checked })} /> Special</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.isSemiSpecial} onChange={(e) => setF({ isSemiSpecial: e.target.checked })} /> Semi Special</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.isOutSource} onChange={(e) => setF({ isOutSource: e.target.checked })} /> Out Source</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.printable} onChange={(e) => setF({ printable: e.target.checked })} /> Printable</label>
          </div>
          <fieldset className="perm-fieldset">
            <legend>Reference Ranges</legend>
            <div className="form-grid">
              <label>Male — Min <input type="number" step="any" value={form.refMin} onChange={(e) => setF({ refMin: e.target.value })} /></label>
              <label>Male — Max <input type="number" step="any" value={form.refMax} onChange={(e) => setF({ refMax: e.target.value })} /></label>
              <label>Female — Min <input type="number" step="any" value={form.refMinFemale} onChange={(e) => setF({ refMinFemale: e.target.value })} /></label>
              <label>Female — Max <input type="number" step="any" value={form.refMaxFemale} onChange={(e) => setF({ refMaxFemale: e.target.value })} /></label>
              <label>Min Critical <input type="number" step="any" value={form.minCritical} onChange={(e) => setF({ minCritical: e.target.value })} /></label>
              <label>Max Critical <input type="number" step="any" value={form.maxCritical} onChange={(e) => setF({ maxCritical: e.target.value })} /></label>
            </div>
          </fieldset>
          <RichTextEditor label="Test Description" value={form.description} onChange={(html) => setF({ description: html })} />
          {form.pattern === 'Collection' && (
            <fieldset className="perm-fieldset">
              <legend>Sub-tests / Parameters</legend>
              {subTests.length === 0 ? <p className="muted">No parameters yet. Add one below.</p> : (
                <table className="table">
                  <thead><tr><th>#</th><th>Parameter</th><th>Units</th><th>Actions</th></tr></thead>
                  <tbody>
                    {[...subTests].sort((a, b) => a.displayNumber - b.displayNumber).map((st) => (
                      <tr key={st.id ?? `${st.name}-${st.displayNumber}`}>
                        <td>{st.displayNumber}</td>
                        <td>{st.name}</td>
                        <td>{st.units || '—'}</td>
                        <td>
                          <button type="button" className="btn-outline" disabled={!st.id} onClick={() => void moveSubTest(st, -1)}>↑</button>{' '}
                          <button type="button" className="btn-outline" disabled={!st.id} onClick={() => void moveSubTest(st, 1)}>↓</button>{' '}
                          <button type="button" className="btn-outline" onClick={() => void removeSubTest(st)}>Remove</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="inline-row">
                <input value={newSub.name} onChange={(e) => setNewSub({ ...newSub, name: e.target.value })} placeholder="Parameter name" aria-label="Parameter name" />
                <input value={newSub.units} onChange={(e) => setNewSub({ ...newSub, units: e.target.value })} placeholder="Units" aria-label="Units" />
                <button type="button" className="btn-outline" onClick={() => void addSubTest()}>Add Parameter</button>
              </div>
            </fieldset>
          )}
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save Test</button>
            <button type="button" className="btn-outline" onClick={() => setShowModal(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
