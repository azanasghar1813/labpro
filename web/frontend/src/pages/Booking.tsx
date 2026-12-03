// New Patient booking (/reception/patient-booking, §3.2) — also the Edit
// form for an existing case (opened from Search with ?caseId=).
// Billing maths (mirrors the server exactly): Net = Total − Discount;
// Discount % and Discount amount stay in sync; Balance = Net − Paid.
// Saving a new booking shows the Patient Saved modal (CASE ID, MRN,
// POS ID, barcode, Qty, Print lab copy, WhatsApp number, and the
// WhatsApp-agent warning when the agent is not detected).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { Barcode, money } from '../clinical';
import { useLookups } from '../components/CaseFilters';

const PAYMENT_MODES = ['Cash', 'Bank', 'JazzCash', 'Easypaisa', 'Bank Account', 'Card', 'Cheque', 'Online'];

interface SelectedTest { testId: number; name: string; price: number; isUrgent: boolean }
interface LookupPatient {
  id: number; mrn: string; full_name: string; phone: string | null; whatsapp_no: string | null;
  age: number | null; age_unit: string | null; gender: string | null;
  cnic: string | null; email: string | null; address: string | null;
  passport: string | null; flight: string | null; ward: string | null;
}
interface SavedCase {
  caseId: string; mrn: string; posId: string; whatsappNo: string;
  printLabCopy: boolean; total: number; discountAmount: number; net: number; paid: number; balance: number;
}

function defaultDueAt(): string {
  const d = new Date(Date.now() + 2 * 60 * 60 * 1000); // +2 hours (§3.2)
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function probeWhatsAppAgent(timeoutMs = 2000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('http://127.0.0.1:3001/status', { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export default function Booking() {
  const [params] = useSearchParams();
  const editCaseId = params.get('caseId');
  const { lookups } = useLookups();

  const [patientName, setPatientName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappNo, setWhatsappNo] = useState('');
  const [age, setAge] = useState('');
  const [ageUnit, setAgeUnit] = useState('Y');
  const [gender, setGender] = useState('Male');
  const [collectionPointId, setCollectionPointId] = useState('');
  const [panelId, setPanelId] = useState('');
  const [consultantId, setConsultantId] = useState('');
  const [dueAt, setDueAt] = useState(defaultDueAt);
  const [testQuery, setTestQuery] = useState('');
  const [testResults, setTestResults] = useState<{ id: number; name: string; price: number; pattern: string }[]>([]);
  const [packageResults, setPackageResults] = useState<{ id: number; name: string; totalPrice: number; tests: { id: number; name: string; price: number }[] }[]>([]);
  const [selected, setSelected] = useState<SelectedTest[]>([]);
  const [showMore, setShowMore] = useState(false);
  const [cnic, setCnic] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [refBy, setRefBy] = useState('');
  const [homeSample, setHomeSample] = useState(false);
  const [homeSampleAddress, setHomeSampleAddress] = useState('');
  // Phlebotomy (Phase 5): the home-collection fields only appear when the
  // lab's Enable Phlebotomy toggle is ON (Lab Setting). Read once on load.
  const [phlebotomyEnabled, setPhlebotomyEnabled] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [sendSlip, setSendSlip] = useState(false);
  const [printLabCopy, setPrintLabCopy] = useState(false);
  const [passport, setPassport] = useState('');
  const [flight, setFlight] = useState('');
  const [ward, setWard] = useState('OUTDOOR');
  const [patientPhoto, setPatientPhoto] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [paid, setPaid] = useState(0);
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [discountReason, setDiscountReason] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedCase | null>(null);
  const [whatsappAgent, setWhatsappAgent] = useState<boolean | null>(null);
  const [lookupResults, setLookupResults] = useState<LookupPatient[] | null>(null);
  const [lookupKind, setLookupKind] = useState<'phone' | 'name' | null>(null);
  const [loadedEdit, setLoadedEdit] = useState(false);

  // Defaults once the lookups arrive: DEMO collection point, DEMO (Cash)
  // panel, Self consultant — the demo's defaults (§3.2).
  useEffect(() => {
    api.get<{ enablePhlebotomy: boolean }>('/lab-settings/phlebotomy')
      .then((d) => setPhlebotomyEnabled(d.enablePhlebotomy))
      .catch(() => setPhlebotomyEnabled(false));
  }, []);
  useEffect(() => {
    if (!lookups || loadedEdit) return;
    if (!collectionPointId) {
      const cp = lookups.collectionPoints.find((c) => c.name === 'DEMO') ?? lookups.collectionPoints[0];
      if (cp) setCollectionPointId(String(cp.id));
    }
    if (!panelId) {
      const p = lookups.panels.find((x) => x.name === 'DEMO') ?? lookups.panels[0];
      if (p) setPanelId(String(p.id));
    }
    if (!consultantId) {
      const c = lookups.consultants.find((x) => x.name === 'Self') ?? lookups.consultants[0];
      if (c) setConsultantId(String(c.id));
    }
  }, [lookups, loadedEdit, collectionPointId, panelId, consultantId]);

  // Edit mode: load the case and pre-fill the form.
  useEffect(() => {
    if (!editCaseId || !lookups || loadedEdit) return;
    api
      .get<{
        case_id: string; full_name: string; phone: string; whatsapp_no: string; age: number;
        age_unit: string; gender: string; collection_point_id: number; panel_id: number;
        consultant_id: number; due_at: string; discount_percent: number; discount_amount?: number; paid: number;
        discount_reason: string; cnic: string; email: string; address: string; ref_by: string;
        home_sample_collection: number; home_sample_address: string; remarks: string;
        send_slip_on_whatsapp: number; print_lab_copy: number; passport: string; flight: string;
        ward: string; tests: { test_id: number; test_name: string; charges: number; is_urgent: number }[];
      }>(`/cases/${encodeURIComponent(editCaseId)}`)
      .then((c) => {
        setPatientName(c.full_name); setPhone(c.phone || ''); setWhatsappNo(c.whatsapp_no || '');
        setAge(String(c.age ?? '')); setAgeUnit(c.age_unit || 'Y'); setGender(c.gender || 'Male');
        setCollectionPointId(String(c.collection_point_id || '')); setPanelId(String(c.panel_id || ''));
        setConsultantId(String(c.consultant_id || ''));
        if (c.due_at) {
          const d = new Date(c.due_at);
          if (!Number.isNaN(d.getTime())) {
            const pad = (n: number) => String(n).padStart(2, '0');
            setDueAt(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
          }
        }
        const editTotal = c.tests.reduce((acc, t) => acc + Number(t.charges), 0);
        const editPct = Number(c.discount_percent || 0);
        setDiscountPercent(editPct);
        setDiscountAmount(c.discount_amount !== undefined ? Number(c.discount_amount) : Math.round(((editTotal * editPct) / 100) * 100) / 100);
        setPaid(Number(c.paid || 0)); setDiscountReason(c.discount_reason || '');
        setCnic(c.cnic || ''); setEmail(c.email || ''); setAddress(c.address || '');
        setRefBy(c.ref_by || ''); setHomeSample(c.home_sample_collection === 1);
        setHomeSampleAddress(c.home_sample_address || ''); setRemarks(c.remarks || '');
        setSendSlip(c.send_slip_on_whatsapp === 1); setPrintLabCopy(c.print_lab_copy === 1);
        setPassport(c.passport || ''); setFlight(c.flight || ''); setWard(c.ward || 'OUTDOOR');
        setSelected(c.tests.map((t) => ({ testId: t.test_id, name: t.test_name, price: Number(t.charges), isUrgent: t.is_urgent === 1 })));
        setLoadedEdit(true);
      })
      .catch(() => setErrors(['Could not load the case to edit.']));
  }, [editCaseId, lookups, loadedEdit]);

  // Live test search ("Advance Search For Test").
  useEffect(() => {
    if (testQuery.trim().length < 1) { setTestResults([]); setPackageResults([]); return; }
    const t = setTimeout(() => {
      api
        .get<{ tests: { id: number; name: string; price: number; pattern: string }[]; packages?: { id: number; name: string; totalPrice: number; tests: { id: number; name: string; price: number }[] }[] }>(`/tests/search?q=${encodeURIComponent(testQuery.trim())}`)
        .then((d) => { setTestResults(d.tests); setPackageResults(d.packages ?? []); })
        .catch(() => { setTestResults([]); setPackageResults([]); });
    }, 200);
    return () => clearTimeout(t);
  }, [testQuery]);

  const total = useMemo(() => selected.reduce((a, t) => a + t.price, 0), [selected]);
  const net = useMemo(() => Math.round((total - discountAmount) * 100) / 100, [total, discountAmount]);
  const balance = useMemo(() => Math.round((net - paid) * 100) / 100, [net, paid]);

  function setDiscountPct(pct: number) {
    const p = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
    setDiscountPercent(p);
    setDiscountAmount(Math.round(((total * p) / 100) * 100) / 100);
  }
  function setDiscountAmt(amt: number) {
    const a = Math.min(total, Math.max(0, Number.isFinite(amt) ? amt : 0));
    setDiscountAmount(a);
    setDiscountPercent(total > 0 ? Math.round(((a / total) * 100) * 100) / 100 : 0);
  }

  function fillFromPatient(p: LookupPatient) {
    setPatientName(p.full_name); setPhone(p.phone || ''); setWhatsappNo(p.whatsapp_no || '');
    setAge(p.age !== null ? String(p.age) : ''); setAgeUnit(p.age_unit || 'Y'); setGender(p.gender || 'Male');
    setCnic(p.cnic || ''); setEmail(p.email || ''); setAddress(p.address || '');
    setPassport(p.passport || ''); setFlight(p.flight || ''); setWard(p.ward || 'OUTDOOR');
    setLookupResults(null);
  }

  async function runLookup(kind: 'phone' | 'name') {
    const q = kind === 'phone' ? phone.trim() : patientName.trim();
    if (q.length < 2) { setErrors([kind === 'phone' ? 'Enter a phone number to search by phone.' : 'Enter a name to search by name.']); return; }
    setErrors([]);
    try {
      const d = await api.get<{ patients: LookupPatient[] }>(
        `/patients/lookup?${kind === 'phone' ? `phone=${encodeURIComponent(q)}` : `name=${encodeURIComponent(q)}`}`,
      );
      setLookupKind(kind);
      setLookupResults(d.patients);
    } catch (err) {
      setErrors([err instanceof ApiError ? err.message : 'Patient lookup failed.']);
    }
  }

  function clearForm() {
    setPatientName(''); setPhone(''); setWhatsappNo(''); setAge(''); setAgeUnit('Y'); setGender('Male');
    setDueAt(defaultDueAt()); setSelected([]); setTestQuery(''); setCnic(''); setEmail(''); setAddress('');
    setRefBy(''); setHomeSample(false); setHomeSampleAddress(''); setRemarks(''); setSendSlip(false);
    setPrintLabCopy(false); setPassport(''); setFlight(''); setWard('OUTDOOR'); setPatientPhoto('');
    setDiscountPercent(0); setDiscountAmount(0); setPaid(0); setPaymentMode('Cash'); setDiscountReason('');
    setErrors([]); setToast(''); setSaved(null);
    if (lookups) {
      const cp = lookups.collectionPoints.find((c) => c.name === 'DEMO') ?? lookups.collectionPoints[0];
      if (cp) setCollectionPointId(String(cp.id));
      // Default panel: the lab's assigned panel (Panels > Assign Panel),
      // falling back to the DEMO panel.
      const assigned = lookups.labSettings?.default_panel_id
        ? lookups.panels.find((x) => x.id === lookups.labSettings.default_panel_id)
        : undefined;
      const p = assigned ?? lookups.panels.find((x) => x.name === 'DEMO') ?? lookups.panels[0];
      if (p) setPanelId(String(p.id));
      const c = lookups.consultants.find((x) => x.name === 'Self') ?? lookups.consultants[0];
      if (c) setConsultantId(String(c.id));
    }
  }

  function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setPatientPhoto(String(reader.result || ''));
    reader.readAsDataURL(f);
  }

  async function saveBooking(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]); setToast('');
    const errs: string[] = [];
    if (!patientName.trim()) errs.push('Patient Name is required.');
    if (!/^(\+92|0)3\d{2}[-\s]?\d{7}$/.test(phone.trim())) errs.push('A valid Phone number is required (e.g. 0300-0000001).');
    if (whatsappNo.trim() && !/^(\+92|0)3\d{2}[-\s]?\d{7}$/.test(whatsappNo.trim())) errs.push('WhatsApp No. is not a valid phone number.');
    if (!age || Number(age) <= 0) errs.push('Age is required and must be greater than 0.');
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.push('Email is not valid.');
    if (selected.length === 0) errs.push('Select at least one test.');
    if (paid > net) errs.push('Paid amount cannot be more than the Net Bill.');
    if (errs.length > 0) { setErrors(errs); return; }
    setBusy(true);
    const parsedDue = dueAt ? new Date(dueAt) : null;
    if (dueAt && (!parsedDue || Number.isNaN(parsedDue.getTime()))) {
      setErrors(['Due Date & Time is invalid.']);
      setBusy(false);
      return;
    }
    const body = {
      patientName: patientName.trim(), phone: phone.trim(), whatsappNo: whatsappNo.trim() || undefined,
      age: Number(age), ageUnit, gender,
      collectionPointId: collectionPointId ? Number(collectionPointId) : undefined,
      panelId: panelId ? Number(panelId) : undefined,
      consultantId: consultantId ? Number(consultantId) : undefined,
      dueAt: parsedDue ? parsedDue.toISOString() : undefined,
      tests: selected.map((t) => ({ testId: t.testId, isUrgent: t.isUrgent })),
      discountPercent, paid, paymentMode, discountReason: discountReason.trim() || undefined,
      cnic: cnic.trim() || undefined, email: email.trim() || undefined, address: address.trim() || undefined,
      refBy: refBy.trim() || undefined, homeSampleCollection: homeSample,
      homeSampleAddress: homeSampleAddress.trim() || undefined, remarks: remarks.trim() || undefined,
      sendSlipOnWhatsapp: sendSlip, printLabCopy,
      passport: passport.trim() || undefined, flight: flight.trim() || undefined, ward,
      patientPhoto: patientPhoto || undefined,
    };
    try {
      const res = editCaseId
        ? await api.put<{ caseId: string; total: number; discountAmount: number; net: number; paid: number; balance: number }>(`/cases/${encodeURIComponent(editCaseId)}`, body)
        : await api.post<SavedCase>('/cases', body);
      setToast('Patient saved successfully.');
      if (!editCaseId) {
        const s = res as SavedCase;
        setSaved(s);
        setWhatsappAgent(null);
        probeWhatsAppAgent().then(setWhatsappAgent);
      } else {
        setSaved({
          caseId: (res as { caseId: string }).caseId, mrn: '', posId: '',
          whatsappNo: whatsappNo.trim(), printLabCopy,
          total: (res as SavedCase).total, discountAmount: (res as SavedCase).discountAmount,
          net: (res as SavedCase).net, paid: (res as SavedCase).paid, balance: (res as SavedCase).balance,
        });
      }
    } catch (err) {
      setErrors([err instanceof ApiError ? err.message : 'Could not save the booking.']);
    } finally {
      setBusy(false);
    }
  }

  const addTest = useCallback((t: { id: number; name: string; price: number }) => {
    setSelected((prev) => (prev.some((s) => s.testId === t.id) ? prev : [...prev, { testId: t.id, name: t.name, price: Number(t.price), isUrgent: false }]));
    setTestQuery(''); setTestResults([]);
  }, []);

  return (
    <div>
      <h2>{editCaseId ? `Edit Booking — Case ${editCaseId}` : 'New Patient'}</h2>
      {toast && <p className="toast ok" role="status">{toast}</p>}
      {errors.length > 0 && (
        <div className="error-box" role="alert">
          {errors.map((e) => <p key={e} className="error">{e}</p>)}
        </div>
      )}

      <form onSubmit={saveBooking}>
        <div className="card form-section">
          <h3>Patient Details</h3>
          <div className="form-grid">
            <label>Search by Phone
              <span className="inline-row">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300-0000001" />
                <button type="button" className="btn-outline" onClick={() => runLookup('phone')}>Search</button>
              </span>
            </label>
            <label>Search by Name
              <span className="inline-row">
                <input value={patientName} onChange={(e) => setPatientName(e.target.value)} placeholder="Patient Name" />
                <button type="button" className="btn-outline" onClick={() => runLookup('name')}>Search</button>
              </span>
            </label>
            {lookupResults !== null && (
              <div className="lookup-results">
                {lookupResults.length === 0 ? (
                  <p className="muted">No returning patient found for this {lookupKind === 'phone' ? 'phone number' : 'name'}.</p>
                ) : (
                  lookupResults.map((p) => (
                    <button key={p.id} type="button" className="lookup-result" onClick={() => fillFromPatient(p)}>
                      {p.full_name} — MRN {p.mrn}{p.phone ? ` — ${p.phone}` : ''}
                    </button>
                  ))
                )}
                <button type="button" className="quick-close" onClick={() => setLookupResults(null)}>Close</button>
              </div>
            )}
            <label>Collection Point
              <select value={collectionPointId} onChange={(e) => setCollectionPointId(e.target.value)} required>
                <option value="">Select collection point</option>
                {lookups?.collectionPoints.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label>Panel
              <select value={panelId} onChange={(e) => setPanelId(e.target.value)} required>
                <option value="">Select panel</option>
                {lookups?.panels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>Consultant
              <select value={consultantId} onChange={(e) => setConsultantId(e.target.value)} required>
                <option value="">Select consultant</option>
                {lookups?.consultants.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label>Patient Name<input value={patientName} onChange={(e) => setPatientName(e.target.value)} placeholder="Patient Name" required /></label>
            <label>Phone<input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300-0000001" required /></label>
            <label>WhatsApp No.<input value={whatsappNo} onChange={(e) => setWhatsappNo(e.target.value)} placeholder="0300-0000001" /></label>
            <label>Age<input type="number" min={1} value={age} onChange={(e) => setAge(e.target.value)} placeholder="30" required /></label>
            <label>Age Unit
              <select value={ageUnit} onChange={(e) => setAgeUnit(e.target.value)}>
                <option value="Y">Y</option><option value="M">M</option><option value="D">D</option>
              </select>
            </label>
            <label>Gender
              <select value={gender} onChange={(e) => setGender(e.target.value)}>
                <option value="Male">Male</option><option value="Female">Female</option>
              </select>
            </label>
            <label>Due Date &amp; Time<input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} required /></label>
            <label>Date &amp; Time<input value={new Date().toLocaleString()} readOnly /></label>
          </div>

          <button type="button" className="btn-outline" onClick={() => setShowMore((s) => !s)}>
            {showMore ? 'Hide Additional Info' : 'Show More — Additional Info'}
          </button>
          {showMore && (
            <div className="form-grid" style={{ marginTop: '1rem' }}>
              <label>CNIC No<input value={cnic} onChange={(e) => setCnic(e.target.value)} placeholder="CNIC No" /></label>
              <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" /></label>
              <label>Address<input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" /></label>
              <label>Ref By<input value={refBy} onChange={(e) => setRefBy(e.target.value)} placeholder="Ref By" /></label>
              <label>Passport<input value={passport} onChange={(e) => setPassport(e.target.value)} placeholder="Passport" /></label>
              <label>Flight<input value={flight} onChange={(e) => setFlight(e.target.value)} placeholder="Flight" /></label>
              <label>Ward<input value={ward} onChange={(e) => setWard(e.target.value)} placeholder="OUTDOOR" /></label>
              <label>Status<input value="Routine" readOnly /></label>
              <label>Patient Photo
                <input type="file" accept="image/*" onChange={onPhoto} />
                {patientPhoto && <img src={patientPhoto} alt="Patient" className="photo-thumb" />}
              </label>
              {phlebotomyEnabled && (
                <>
                  <label className="checkbox-row"><input type="checkbox" checked={homeSample} onChange={(e) => setHomeSample(e.target.checked)} /> Home Sample Collection</label>
                  <label>Home Sample Address<input value={homeSampleAddress} onChange={(e) => setHomeSampleAddress(e.target.value)} placeholder="Home Sample Address" disabled={!homeSample} /></label>
                </>
              )}
              <label>Remarks<input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Remarks" /></label>
              <label className="checkbox-row"><input type="checkbox" checked={sendSlip} onChange={(e) => setSendSlip(e.target.checked)} /> Send Slip on WhatsApp</label>
              <label className="checkbox-row"><input type="checkbox" checked={printLabCopy} onChange={(e) => setPrintLabCopy(e.target.checked)} /> Print Lab Copy</label>
            </div>
          )}
        </div>

        <div className="card form-section">
          <h3>Advance Search For Test</h3>
          <input value={testQuery} onChange={(e) => setTestQuery(e.target.value)} placeholder="Search for a test…" aria-label="Advance Search For Test" />
          {testResults.length > 0 && (
            <div className="lookup-results">
              {testResults.map((t) => (
                <button key={t.id} type="button" className="lookup-result" onClick={() => addTest(t)}>
                  {t.name} — Rs {money(t.price)} ({t.pattern})
                </button>
              ))}
            </div>
          )}
          {packageResults.length > 0 && (
            <div className="lookup-results">
              {packageResults.map((pkg) => (
                <button
                  key={`pkg-${pkg.id}`}
                  type="button"
                  className="lookup-result"
                  onClick={() => {
                    // A package adds all of its tests at once (§3.21).
                    setSelected((prev) => {
                      const next = [...prev];
                      for (const t of pkg.tests) {
                        if (!next.some((s) => s.testId === t.id)) {
                          next.push({ testId: t.id, name: t.name, price: Number(t.price), isUrgent: false });
                        }
                      }
                      return next;
                    });
                    setTestQuery(''); setTestResults([]); setPackageResults([]);
                  }}
                >
                  📦 Package: {pkg.name} — Rs {money(pkg.totalPrice)} ({pkg.tests.length} tests: {pkg.tests.map((t) => t.name).join(', ')})
                </button>
              ))}
            </div>
          )}
          {selected.length === 0 ? (
            <p className="muted">No tests selected yet. Search for a test above and click it to add it.</p>
          ) : (
            <table className="table">
              <thead><tr><th>Test</th><th>Charges</th><th>Discount</th><th>Net Bill</th><th>Due</th><th>Urgent</th><th>Remove</th></tr></thead>
              <tbody>
                {selected.map((t) => {
                  const disc = total > 0 ? Math.round(((t.price / total) * discountAmount) * 100) / 100 : 0;
                  const testNet = Math.round((t.price - disc) * 100) / 100;
                  const due = net > 0 ? Math.round(((testNet / net) * balance) * 100) / 100 : 0;
                  return (
                    <tr key={t.testId}>
                      <td>{t.name}</td>
                      <td>{money(t.price)}</td>
                      <td>{money(disc)}</td>
                      <td>{money(testNet)}</td>
                      <td>{money(due)}</td>
                      <td><input type="checkbox" checked={t.isUrgent} onChange={(e) => setSelected((prev) => prev.map((s) => (s.testId === t.testId ? { ...s, isUrgent: e.target.checked } : s)))} aria-label={`Urgent ${t.name}`} /></td>
                      <td><button type="button" className="btn-outline" onClick={() => setSelected((prev) => prev.filter((s) => s.testId !== t.testId))}>Remove</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="card form-section">
          <h3>Billing</h3>
          <div className="form-grid">
            <label>Total Bill<input value={money(total)} readOnly /></label>
            <label>Total Discount %<input type="number" min={0} max={100} step={0.01} value={discountPercent} onChange={(e) => setDiscountPct(Number(e.target.value))} /></label>
            <label>Total Discount<input type="number" min={0} step={0.01} value={discountAmount} onChange={(e) => setDiscountAmt(Number(e.target.value))} /></label>
            <label>Net Bill<input value={money(net)} readOnly /></label>
            <label>Cash Payment / Paid<input type="number" min={0} step={0.01} value={paid} onChange={(e) => setPaid(Math.max(0, Number(e.target.value) || 0))} /></label>
            <label>Payment Mode
              <select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
                {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label>Discount Reason<input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="Discount Reason" /></label>
            <label>Balance<input value={money(balance)} readOnly /></label>
          </div>
          <div className="form-actions">
            <button type="button" className="btn-outline" onClick={clearForm}>Clear Form</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Booking'}</button>
          </div>
        </div>
      </form>

      {saved && (
        <div className="modal-backdrop" role="dialog" aria-label="Patient Saved">
          <div className="modal modal-wide">
            <h2>Patient Saved</h2>
            <dl className="saved-grid">
              <dt>CASE ID</dt><dd>{saved.caseId}</dd>
              {saved.mrn && (<><dt>MRN</dt><dd>{saved.mrn}</dd></>)}
              {saved.posId && (<><dt>POS ID</dt><dd>{saved.posId}</dd></>)}
              <dt>Qty</dt><dd>1</dd>
              <dt>Print lab copy</dt><dd>{saved.printLabCopy ? 'Yes' : 'No'}</dd>
              <dt>WhatsApp</dt><dd>{saved.whatsappNo}</dd>
              <dt>Total Bill</dt><dd>{money(saved.total)}</dd>
              <dt>Discount</dt><dd>{money(saved.discountAmount)}</dd>
              <dt>Net Bill</dt><dd>{money(saved.net)}</dd>
              <dt>Paid</dt><dd>{money(saved.paid)}</dd>
              <dt>Balance</dt><dd>{money(saved.balance)}</dd>
            </dl>
            <Barcode value={saved.caseId} />
            {whatsappAgent === false && (
              <p className="warning">WhatsApp agent is not installed. <Link to="/home">How to install?</Link></p>
            )}
            {whatsappAgent === true && <p className="ok">WhatsApp agent detected — the slip can be sent on WhatsApp.</p>}
            <div className="form-actions">
              <button type="button" className="btn-primary" onClick={() => { setSaved(null); if (!editCaseId) clearForm(); }}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
