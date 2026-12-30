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
import { Barcode, formatCnic, formatPkPhone, isValidCnic, isValidPkPhone, money } from '../clinical';
import { useLookups } from '../components/CaseFilters';
import DateTimePicker from '../components/DateTimePicker';
import SearchableSelect from '../components/SearchableSelect';
import SlipPreviewModal from '../components/SlipPreviewModal';
import TestPanelModal, { type CatalogTestItem } from '../components/TestPanelModal';

const PAYMENT_MODES = ['Cash', 'Bank', 'JazzCash', 'Easypaisa', 'Bank Account', 'Card', 'Cheque', 'Online'];

const cbc = (t: {name:string}) => /^(cbc|cbc \(dengue\)|complete blood count \(cbc\))$/i.test(t.name);
const bookingId = () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
interface SelectedTest {
  packageId?: number;
  specimen?: string | null;
  container?: string | null;
  testId: number;
  name: string;
  shortCode?: string | null;
  price: number;
  isUrgent: boolean;
  dueAt: string;
  outsourceLabId?: number | null;
}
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

interface LocalAgentState {
  installed: boolean;
  configured?: boolean;
  version?: string | null;
}

async function probeLocalAgent(url: string, timeoutMs = 2000): Promise<LocalAgentState> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { installed: false };
    let body: { configured?: boolean; version?: string } = {};
    try { body = await res.json(); } catch { /* plain text */ }
    return {
      installed: true,
      configured: body.configured !== undefined ? body.configured : true,
      version: body.version || null,
    };
  } catch {
    return { installed: false };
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
  const [gender, setGender] = useState('');
  const [patient, setPatient] = useState<LookupPatient | null>(null);
  const [bookingKey,setBookingKey] = useState(bookingId);
  const [panelQuery,setPanelQuery] = useState('');
  const [searchError,setSearchError] = useState('');
  const [collectionPointId, setCollectionPointId] = useState('');
  const [panelId, setPanelId] = useState('');
  const [consultantId, setConsultantId] = useState('');
  const [specimen, setSpecimen] = useState('Taken in Lab');
  const [dueAt, setDueAt] = useState(defaultDueAt);
  const [testQuery, setTestQuery] = useState('');
  const [testResults, setTestResults] = useState<{ id: number; name: string; shortCode?: string | null; price: number; pattern: string; department?: string | null }[]>([]);
  const [packageResults, setPackageResults] = useState<{ id: number; name: string; totalPrice: number; tests: { id: number; name: string; price: number }[] }[]>([]);
  const [cart, setSelected] = useState<SelectedTest[]>([]);
  const rates = useMemo(()=>new Map((lookups?.panelRates ?? []).filter(r=>r.panel_id===Number(panelId)).map(r=>[r.test_id,Number(r.price)])),[lookups,panelId]);
  const selected = useMemo(()=>cart.map(t=>t.packageId ? t : {...t,price:rates.get(t.testId) ?? t.price}),[cart,rates]);
  const [showTestPanel, setShowTestPanel] = useState(false);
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
  const [savedQty, setSavedQty] = useState(1);
  const [savedPrintLabCopy, setSavedPrintLabCopy] = useState(false);
  const [savedWhatsapp, setSavedWhatsapp] = useState('');
  const [slipCaseId, setSlipCaseId] = useState<string | null>(null);
  const [printingAgent, setPrintingAgent] = useState<LocalAgentState | null>(null);
  const [whatsappAgent, setWhatsappAgent] = useState<LocalAgentState | null>(null);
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
      const p = lookups.panels.find(x => x.id === lookups.labSettings?.default_panel_id) ?? lookups.panels.find((x) => x.name === 'DEMO') ?? lookups.panels[0];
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
        discount_reason: string; cnic: string; email: string; address: string; ref_by: string; specimen?: string;
        home_sample_collection: number; home_sample_address: string; remarks: string;
        send_slip_on_whatsapp: number; print_lab_copy: number; passport: string; flight: string;
        ward: string; tests: { base_price?:number; due_at?:string; package_id?:number; test_id: number; test_name: string; short_code?: string | null; charges: number; is_urgent: number; outsource_lab_id?: number | null }[];
      }>(`/cases/${encodeURIComponent(editCaseId)}`)
      .then((c) => {
        setPatientName(c.full_name); setPhone(formatPkPhone(c.phone || '')); setWhatsappNo(formatPkPhone(c.whatsapp_no || ''));
        setAge(String(c.age ?? '')); setAgeUnit(c.age_unit || 'Y'); setGender(c.gender || 'Male');
        setCollectionPointId(String(c.collection_point_id || '')); setPanelId(String(c.panel_id || ''));
        setConsultantId(String(c.consultant_id || ''));
        let loadedDue = dueAt;
        if (c.due_at) {
          const d = new Date(c.due_at);
          if (!Number.isNaN(d.getTime())) {
            const pad = (n: number) => String(n).padStart(2, '0');
            loadedDue = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
            setDueAt(loadedDue);
          }
        }
        const editTotal = c.tests.reduce((acc, t) => acc + Number(t.charges), 0);
        const editPct = Number(c.discount_percent || 0);
        setDiscountPercent(editPct);
        setDiscountAmount(c.discount_amount !== undefined ? Number(c.discount_amount) : Math.round(((editTotal * editPct) / 100) * 100) / 100);
        setPaid(Number(c.paid || 0)); setDiscountReason(c.discount_reason || '');
        setCnic(formatCnic(c.cnic || '')); setEmail(c.email || ''); setAddress(c.address || '');
        setRefBy(c.ref_by || ''); setHomeSample(c.home_sample_collection === 1);
        setHomeSampleAddress(c.home_sample_address || ''); setRemarks(c.remarks || '');
        setSendSlip(c.send_slip_on_whatsapp === 1); setPrintLabCopy(c.print_lab_copy === 1);
        setPassport(c.passport || ''); setFlight(c.flight || ''); setWard(c.ward || 'OUTDOOR');
        setSpecimen(c.specimen || 'Taken in Lab');
        setSelected(c.tests.map((t) => ({
          testId: t.test_id,
          name: t.test_name,
          shortCode: t.short_code ?? null,
          price: Number(t.package_id ? t.charges : t.base_price ?? t.charges),
          isUrgent: t.is_urgent === 1,
          packageId:t.package_id,
          dueAt: t.due_at ? new Date(new Date(t.due_at).getTime() - new Date(t.due_at).getTimezoneOffset()*60000).toISOString().slice(0,16) : loadedDue,
          outsourceLabId: t.outsource_lab_id ?? null,
        })));
        setLoadedEdit(true);
      })
      .catch(() => setErrors(['Could not load the case to edit.']));
  }, [editCaseId, lookups, loadedEdit]);

  // Live test search ("Advance Search For Test").
  useEffect(() => {
    let current = true;
    setSearchError('');
    setTestResults([]); setPackageResults([]);
    if (testQuery.trim().length < 1) { setTestResults([]); setPackageResults([]); return; }
    const t = setTimeout(() => {
      api
        .get<{ tests: { id: number; name: string; shortCode?: string | null; price: number; pattern: string; department?: string | null }[]; packages?: { id: number; name: string; totalPrice: number; tests: { id: number; name: string; price: number }[] }[] }>(`/tests/search?q=${encodeURIComponent(testQuery.trim())}`)
        .then((d) => { if (!current) return; setTestResults(d.tests); setPackageResults(d.packages ?? []); })
        .catch(() => { if(current) setSearchError('Search failed. Check connection and retry.'); });
    }, 200);
    return () => { current = false; clearTimeout(t); };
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
    setPatient(p); setPatientName(p.full_name); setPhone(formatPkPhone(p.phone || '')); setWhatsappNo(formatPkPhone(p.whatsapp_no || ''));
    setAge(p.age !== null ? String(p.age) : ''); setAgeUnit(p.age_unit || 'Y'); setGender(p.gender || 'Male');
    setCnic(formatCnic(p.cnic || '')); setEmail(p.email || ''); setAddress(p.address || '');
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
    setPatient(null); setBookingKey(bookingId());
    setPatientName(''); setPhone(''); setWhatsappNo(''); setAge(''); setAgeUnit('Y'); setGender('');
    setDueAt(defaultDueAt()); setSelected([]); setTestQuery(''); setCnic(''); setEmail(''); setAddress('');
    setRefBy(''); setHomeSample(false); setHomeSampleAddress(''); setRemarks(''); setSendSlip(false);
    setPrintLabCopy(false); setPassport(''); setFlight(''); setWard('OUTDOOR'); setSpecimen('Taken in Lab'); setPatientPhoto('');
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
    if (!isValidPkPhone(phone)) errs.push('A valid Phone number is required (0300-0000000).');
    if (whatsappNo.trim() && !isValidPkPhone(whatsappNo)) errs.push('WhatsApp No. must be in 0300-0000000 format.');
    if (cnic.trim() && !isValidCnic(cnic)) errs.push('CNIC must be in 32203-1234567-8 format.');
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
      bookingKey, patientId:patient?.id,
      patientName: patientName.trim(), phone: phone.trim(), whatsappNo: whatsappNo.trim() || undefined,
      age: Number(age), ageUnit, gender,
      collectionPointId: collectionPointId ? Number(collectionPointId) : undefined,
      panelId: panelId ? Number(panelId) : undefined,
      consultantId: consultantId ? Number(consultantId) : undefined,
      specimen,
      dueAt: parsedDue ? parsedDue.toISOString() : undefined,
      tests: selected.map((t) => ({
        testId: t.testId, packageId:t.packageId, dueAt:t.dueAt ? new Date(t.dueAt).toISOString() : undefined,
        isUrgent: t.isUrgent,
        price: t.price,
        outsourceLabId: t.outsourceLabId || null,
      })),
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
        setSavedQty(1);
        setSavedPrintLabCopy(!!s.printLabCopy);
        setSavedWhatsapp(String(s.whatsappNo || '').replace(/^\+?92/, '').replace(/^0/, ''));
        setPrintingAgent(null);
        setWhatsappAgent(null);
        probeLocalAgent('http://127.0.0.1:59160/status').then(setPrintingAgent);
        probeLocalAgent('http://127.0.0.1:3001/status').then(setWhatsappAgent);
      } else {
        setSaved({
          caseId: (res as { caseId: string }).caseId, mrn: '', posId: '',
          whatsappNo: whatsappNo.trim(), printLabCopy,
          total: (res as SavedCase).total, discountAmount: (res as SavedCase).discountAmount,
          net: (res as SavedCase).net, paid: (res as SavedCase).paid, balance: (res as SavedCase).balance,
        });
        setSavedQty(1);
        setSavedPrintLabCopy(printLabCopy);
        setSavedWhatsapp(whatsappNo.trim().replace(/^\+?92/, '').replace(/^0/, ''));
        setPrintingAgent(null);
        setWhatsappAgent(null);
        probeLocalAgent('http://127.0.0.1:59160/status').then(setPrintingAgent);
        probeLocalAgent('http://127.0.0.1:3001/status').then(setWhatsappAgent);
      }
    } catch (err) {
      setErrors([err instanceof ApiError ? err.message : 'Could not save the booking.']);
    } finally {
      setBusy(false);
    }
  }

  const addTest = useCallback((t: CatalogTestItem) => {
    if (cbc(t)) { setPanelQuery('CBC'); setShowTestPanel(true); return; }
    setSelected((prev) => (prev.some((s) => s.testId === t.id) ? prev : [
      ...prev,
      { testId: t.id, name: t.name, specimen:t.specimen, container:t.container, shortCode: t.shortCode ?? null, price: Number(t.price), isUrgent: false, dueAt, outsourceLabId: null },
    ]));
    setTestQuery(''); setTestResults([]); setPackageResults([]);
  }, [dueAt]);

  function applyTestPanelSelection(chosen: CatalogTestItem[]) {
    setSelected((prev) => {
      const prevById = new Map(prev.map((s) => [s.testId, s]));
      return chosen.map((t) => {
        const existing = prevById.get(t.id);
        return existing ?? {
          testId: t.id,
          name: t.name,
          specimen:t.specimen, container:t.container, shortCode: t.shortCode ?? null,
          price: Number(t.price),
          isUrgent: false,
          dueAt,
          outsourceLabId: null,
        };
      });
    });
  }

  function handleCaseDueAtChange(nextDueAt: string) {
    setDueAt(nextDueAt);
    setSelected((prev) => prev.map((s) => s.dueAt === dueAt ? { ...s, dueAt: nextDueAt } : s));
  }

  return (
    <div className="bk-page">
      {editCaseId && <h2>Edit Booking — Case {editCaseId}</h2>}
      {toast && <p className="toast ok" role="status">{toast}</p>}
      {errors.length > 0 && (
        <div className="error-box" role="alert">
          {errors.map((e) => <p key={e} className="error">{e}</p>)}
        </div>
      )}

      {!editCaseId && <div className="order-context">
        <strong>{patient ? `Returning patient · ${patient.full_name} · MRN ${patient.mrn}` : 'New patient · Find an existing record by phone or name'}</strong>
        {patient && <button type="button" className="btn-outline" onClick={()=>{const contact=phone; clearForm(); setPhone(contact);}}>New family member</button>}
      </div>}
      <form onSubmit={saveBooking} className="bk-layout">
        <div className="bk-main">
          {/* PATIENT INFORMATION */}
          <section className="bk-card">
            <div className="bk-card-head">
              <span className="bk-card-title">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                PATIENT INFORMATION
              </span>
            </div>

            <div className="bk-grid-5">
              <label className="bk-field">
                <span>Booking Date &amp; Time <em className="req">*</em></span>
                <input className="bk-readonly" value={new Date().toLocaleString()} readOnly />
              </label>
              <div className="bk-field">
                <span>Due Date &amp; Time <em className="req">*</em></span>
                <DateTimePicker value={dueAt} onChange={handleCaseDueAtChange} required />
              </div>
              <label className="bk-field">
                <span>Phone <em className="req">*</em></span>
                <span className="bk-input-icon-wrap">
                  <input type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(formatPkPhone(e.target.value))} placeholder="0300-0000000" maxLength={12} required />
                  <button type="button" className="bk-inline-icon-btn" onClick={() => runLookup('phone')} title="Search returning patient by phone" aria-label="Search by phone">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                  </button>
                </span>
              </label>
              <label className="bk-field">
                <span>WhatsApp</span>
                <span className="bk-input-icon-wrap">
                  <input type="tel" inputMode="numeric" value={whatsappNo} onChange={(e) => setWhatsappNo(formatPkPhone(e.target.value))} placeholder="0300-0000000" maxLength={12} />
                  <span className="bk-inline-icon-static" aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
                  </span>
                </span>
              </label>
              <label className="bk-field">
                <span>Patient Name <em className="req">*</em></span>
                <span className="bk-input-icon-wrap">
                  <input readOnly={!!patient || !!editCaseId} value={patientName} onChange={(e) => setPatientName(e.target.value)} placeholder="Full name" required />
                  <button type="button" className="bk-inline-icon-btn" onClick={() => runLookup('name')} title="Search returning patient by name" aria-label="Search by name">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                  </button>
                </span>
              </label>

              {lookupResults !== null && (
                <div className="lookup-results">
                  {lookupResults.length === 0 ? (
                    <p className="muted" style={{ padding: '0.6rem 0.9rem', margin: 0 }}>No returning patient found for this {lookupKind === 'phone' ? 'phone number' : 'name'}.</p>
                  ) : (
                    lookupResults.map((p) => (
                      <button key={p.id} type="button" className="lookup-result" onClick={() => fillFromPatient(p)}>
                        {p.full_name} — MRN {p.mrn}{p.phone ? ` — ${p.phone.slice(-4).padStart(10,"*")}` : ''}
                      </button>
                    ))
                  )}
                  <button type="button" className="quick-close" onClick={() => setLookupResults(null)}>Close</button>
                </div>
              )}

              <label className="bk-field">
                <span>Age <em className="req">*</em></span>
                <input type="number" min={1} value={age} onChange={(e) => setAge(e.target.value)} placeholder="0" required />
              </label>
              <label className="bk-field">
                <span>Age Unit <em className="req">*</em></span>
                <select value={ageUnit} onChange={(e) => setAgeUnit(e.target.value)}>
                  <option value="Y">Years</option>
                  <option value="M">Months</option>
                  <option value="D">Days</option>
                </select>
              </label>
              <label className="bk-field">
                <span>Gender <em className="req">*</em></span>
                <select required value={gender} onChange={(e) => setGender(e.target.value)}>
                  <option value="">Select gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </label>
              <label className="bk-field">
                <span>CNIC</span>
                <input inputMode="numeric" value={cnic} onChange={(e) => setCnic(formatCnic(e.target.value))} placeholder="32203-1234567-8" maxLength={15} />
              </label>
              <div className="bk-field">
                <span>Consultant <em className="req">*</em></span>
                <SearchableSelect
                  value={consultantId}
                  onChange={setConsultantId}
                  options={(lookups?.consultants ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
                  placeholder="Search consultant..."
                  searchPlaceholder="Type consultant name…"
                  required
                />
              </div>

              <div className="bk-field">
                <span>Collection Point <em className="req">*</em></span>
                <SearchableSelect
                  value={collectionPointId}
                  onChange={setCollectionPointId}
                  options={(lookups?.collectionPoints ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
                  placeholder="Select collection point"
                  searchPlaceholder="Type collection point…"
                  required
                />
              </div>
              <div className="bk-field">
                <span>Panel <em className="req">*</em></span>
                <SearchableSelect
                  value={panelId}
                  onChange={setPanelId}
                  options={(lookups?.panels ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
                  placeholder="Select panel"
                  searchPlaceholder="Type panel name…"
                  required
                />
              </div>
              <label className="bk-field">
                <span>Collection source <em className="req">*</em></span>
                <select value={specimen} onChange={(e) => setSpecimen(e.target.value)} required>
                  <option value="Taken in Lab">Taken in Lab</option>
                  <option value="Brought to Lab">Brought to Lab</option>
                  <option value="Produced in Lab">Produced in Lab</option>
                </select>
              </label>
              <label className="bk-field">
                <span>Address</span>
                <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, City, Province.." />
              </label>
              <label className="bk-field bk-span-2">
                <span>Note</span>
                <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Clinical notes..." />
              </label>
            </div>

            <div className="bk-flags-row">
              <label className="checkbox-row"><input type="checkbox" checked={sendSlip} onChange={(e) => setSendSlip(e.target.checked)} /> Send Slip on WhatsApp</label>
              <label className="checkbox-row"><input type="checkbox" checked={printLabCopy} onChange={(e) => setPrintLabCopy(e.target.checked)} /> Print Lab Copy</label>
              {phlebotomyEnabled && (
                <label className="checkbox-row"><input type="checkbox" checked={homeSample} onChange={(e) => setHomeSample(e.target.checked)} /> Home Sample Collection</label>
              )}
            </div>
            {phlebotomyEnabled && homeSample && (
              <div className="bk-home-addr">
                <label className="bk-field">
                  <span>Home Sample Address</span>
                  <input value={homeSampleAddress} onChange={(e) => setHomeSampleAddress(e.target.value)} placeholder="Home Sample Address" />
                </label>
              </div>
            )}
          </section>

          {/* TEST SEARCH */}
          <section className="bk-card">
            <div className="bk-card-head">
              <span className="bk-card-title">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                TEST SEARCH
              </span>
              <button type="button" className="bk-open-panel-btn" onClick={() => {setPanelQuery("");setShowTestPanel(true);}}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
                Browse tests
              </button>
            </div>

            <div className="bk-test-search-wrap">
              <input
                className="bk-test-search-input"
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                placeholder="Type test name or code..."
                aria-label="Advance Search For Test"
              />
              <svg className="bk-test-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
            </div>

            {searchError && <p role="alert">{searchError}</p>}
            {testResults.length > 0 && (
              <div className="lookup-results">
                {testResults.map((t) => (
                  <button key={t.id} type="button" className="lookup-result bk-search-item" onClick={() => addTest(t)}>
                    <span>
                      {t.shortCode && <span className="bk-code-pill" style={{ marginRight: 8 }}>{t.shortCode}</span>}
                      <strong>{t.name}</strong>
                      {t.department && <span className="muted small" style={{ marginLeft: 8 }}>({t.department})</span>}
                    </span>
                    <span className="bk-search-meta">
                      <span className="muted">{t.pattern}</span>
                      <strong>Rs {money(rates.get(t.id) ?? t.price)}</strong>
                    </span>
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
                      if (pkg.tests.some(t=>selected.some(s=>s.testId===t.id)) || [...selected,...pkg.tests].filter(cbc).length>1) {
                        setSearchError('Overlapping tests. Remove the individual tests first to use package pricing.'); return;
                      }
                      setSelected((prev) => {
                        const next = [...prev];
                        for (const t of pkg.tests) {
                          if (!next.some((s) => s.testId === t.id)) {
                            next.push({ packageId:pkg.id, testId: t.id, name: t.name, price: Number(t.price), isUrgent: false, dueAt });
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
              <div className="bk-test-empty">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m18 2 4 4" /><path d="m17 7 3-3" /><path d="M19 9 8.7 19.3c-1 1-2.5 1-3.4 0l-.6-.6c-1-1-1-2.5 0-3.4L15 5" /><path d="m9 11 4 4" /><path d="m5 19-3 3" /><path d="m14 4 6 6" /></svg>
                <span>Search &amp; add tests above</span>
              </div>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Test Name</th>
                    <th>Out Sourced To</th>
                    <th>Due Date &amp; Time</th>
                    <th style={{ textAlign: 'right' }}>Price</th>
                    <th>Urgent</th>
                    <th>Remove</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.map((t) => (
                    <tr key={t.testId}>
                      <td><span className="muted small">{t.shortCode || t.testId}</span></td>
                      <td><strong>{t.name}</strong></td>
                      <td>
                        <select
                          className="bk-outsource-select"
                          value={t.outsourceLabId ? String(t.outsourceLabId) : ''}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : null;
                            setSelected((prev) => prev.map((s) => (s.testId === t.testId ? { ...s, outsourceLabId: val } : s)));
                          }}
                          aria-label={`Outsource lab for ${t.name}`}
                        >
                          <option value="">In-House (Lab)</option>
                          {(lookups?.outsourceLabs ?? []).map((ol) => (
                            <option key={ol.id} value={ol.id}>{ol.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <DateTimePicker
                          compact
                          value={t.dueAt}
                          onChange={(val) => setSelected((prev) => prev.map((s) => (s.testId === t.testId ? { ...s, dueAt: val } : s)))}
                        />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <input
                          type="number"
                          min={0}
                          step="1"
                          className="bk-price-input"
                          value={t.price}
                          readOnly
                          aria-label={`Price for ${t.name}`}
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={t.isUrgent}
                          onChange={(e) => setSelected((prev) => prev.map((s) => (s.testId === t.testId ? { ...s, isUrgent: e.target.checked } : s)))}
                          aria-label={`Urgent ${t.name}`}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-outline"
                          onClick={() => setSelected((prev) => prev.filter((s) => t.packageId ? s.packageId !== t.packageId : s.testId !== t.testId))}
                        >
                          {t.packageId ? 'Remove package' : 'Remove'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {selected.map(t=>t.specimen && <p className="sample-note" key={t.testId}>{t.name} · {t.specimen}{t.container && t.container!==t.specimen ? ' / '+t.container : ''}</p>)}
            <div className="bk-test-count">{selected.length} test(s) selected</div>
          </section>
          {/* ADDITIONAL INFO */}
          <section className="bk-card">
            <div className="bk-card-head">
              <span className="bk-card-title">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
                ADDITIONAL INFO
              </span>
              <button type="button" className="bk-toggle-pill" onClick={() => setShowMore((s) => !s)}>
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ transform: showMore ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.16s ease' }}
                  aria-hidden="true"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
                <span>{showMore ? 'Show Less' : 'Show More'}</span>
                <span className="bk-toggle-plus" aria-hidden="true">{showMore ? '−' : '+'}</span>
              </button>
            </div>

            {showMore && (
              <div className="bk-additional-body">
                <div className="bk-grid-5">
                  <label className="bk-field">
                    <span>Email</span>
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@domain.com" />
                  </label>
                  <label className="bk-field">
                    <span>Passport #</span>
                    <input value={passport} onChange={(e) => setPassport(e.target.value)} placeholder="AA1234567" />
                  </label>
                  <label className="bk-field">
                    <span>Flight #</span>
                    <input value={flight} onChange={(e) => setFlight(e.target.value)} placeholder="PK-301" />
                  </label>
                  <label className="bk-field">
                    <span>Ward</span>
                    <select value={ward} onChange={(e) => setWard(e.target.value)}>
                      <option value="OUTDOOR">OUTDOOR</option>
                      <option value="INDOOR">INDOOR</option>
                      <option value="EMERGENCY">EMERGENCY</option>
                      <option value="ICU">ICU</option>
                    </select>
                  </label>
                  <label className="bk-field">
                    <span>Ref By</span>
                    <input value={refBy} onChange={(e) => setRefBy(e.target.value)} placeholder="Referred by" />
                  </label>
                </div>

                <div className="bk-photo-row">
                  <span className="bk-photo-label">PATIENT PHOTO</span>
                  <div className="bk-photo-box">
                    <div className="bk-photo-preview">
                      {patientPhoto ? (
                        <img src={patientPhoto} alt="Patient" />
                      ) : (
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#93c5fd" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                      )}
                    </div>
                    <div className="bk-photo-btns">
                      <label className="bk-photo-btn bk-photo-camera">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
                        Camera
                        <input type="file" accept="image/*" capture="environment" onChange={onPhoto} hidden />
                      </label>
                      <label className="bk-photo-btn">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" /></svg>
                        Browse
                        <input type="file" accept="image/*" onChange={onPhoto} hidden />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

        </div>

        {/* RIGHT SIDEBAR: BILLING */}
        <aside className="bk-sidebar">
          <section className="bk-card">
            <div className="bk-card-head">
              <span className="bk-card-title">BILLING</span>
            </div>

            <div className="bk-billing-grid">
              <label className="bk-field">
                <span>Total Bill</span>
                <input className="bk-readonly" value={money(total)} readOnly />
              </label>
              <label className="bk-field">
                <span>Discount (Fix)</span>
                <input type="number" min={0} step={0.01} value={discountAmount} onChange={(e) => setDiscountAmt(Number(e.target.value))} />
              </label>
              <label className="bk-field">
                <span>Discount (%)</span>
                <input type="number" min={0} max={100} step={0.01} value={discountPercent} onChange={(e) => setDiscountPct(Number(e.target.value))} />
              </label>
              <label className="bk-field">
                <span>Net Bill</span>
                <input className="bk-readonly" value={money(net)} readOnly />
              </label>
              <label className="bk-field">
                <span>Paid</span>
                <span className="bk-input-icon-wrap">
                  <input type="number" min={0} step={0.01} value={paid} onChange={(e) => setPaid(Math.max(0, Number(e.target.value) || 0))} />
                  <button
                    type="button"
                    className="bk-inline-icon-btn"
                    title="Pay full Net Bill"
                    aria-label="Pay full Net Bill"
                    onClick={() => setPaid(net)}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2" /><path d="M6 12h.01M18 12h.01" /></svg>
                  </button>
                </span>
              </label>
              <label className="bk-field">
                <span>Balance</span>
                <input className="bk-readonly" value={money(balance)} readOnly />
              </label>
              <label className="bk-field">
                <span>Payment Mode</span>
                <select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
                  {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label className="bk-field">
                <span>Due Received</span>
                <input className="bk-readonly" value="0.00" readOnly />
              </label>
            </div>

            <label className="bk-field" style={{ marginTop: '0.65rem', marginBottom: 0 }}>
              <span>Reason (Optional)</span>
              <input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="Why discount?" />
            </label>
          </section>

          <div className="bk-card bk-actions-card">
            <button type="submit" className="bk-save-btn" disabled={busy}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></svg>
              {busy ? 'Saving…' : 'Save Booking'}
            </button>
            <button type="button" className="bk-reset-btn" onClick={clearForm}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></svg>
              Reset Form
            </button>
          </div>
        </aside>
      </form>

      {saved && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Patient Saved">
          <div className="modal psaved-modal">
            <div className="psaved-head">
              <div>
                <h2 className="psaved-title">Patient Saved</h2>
                <p className="psaved-subtitle">Confirm the booking details before opening the slip.</p>
              </div>
              <button
                type="button"
                className="psaved-close"
                aria-label="Close"
                onClick={() => { setSaved(null); if (!editCaseId) clearForm(); }}
              >
                ✕
              </button>
            </div>

            <div className="psaved-meta-row">
              <div className="psaved-pill-box">
                <span className="psaved-pill-label">CASE ID</span>
                <strong className="psaved-pill-val">{saved.caseId}</strong>
              </div>
              {saved.mrn && (
                <div className="psaved-pill-box">
                  <span className="psaved-pill-label">MRN NUMBER</span>
                  <strong className="psaved-pill-val">{saved.mrn}</strong>
                </div>
              )}
              {saved.posId && (
                <div className="psaved-pill-box">
                  <span className="psaved-pill-label">POS ID</span>
                  <strong className="psaved-pill-val">{saved.posId}</strong>
                </div>
              )}
              <label className="checkbox-row psaved-labcopy">
                <input
                  type="checkbox"
                  checked={savedPrintLabCopy}
                  onChange={(e) => setSavedPrintLabCopy(e.target.checked)}
                />
                <span>Print lab copy of slip</span>
              </label>
            </div>

            <div className="psaved-barcode-card">
              <div className="psaved-barcode-wrap">
                <Barcode value={saved.caseId} />
              </div>
              <div className="psaved-qty-wrap">
                <span className="psaved-qty-label">Qty</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={savedQty}
                  onChange={(e) => setSavedQty(Math.max(1, Number(e.target.value) || 1))}
                  className="psaved-qty-input"
                  aria-label="Slip print quantity"
                />
              </div>
              <div className="psaved-agent-slot">
                {printingAgent === null && (
                  <span className="psaved-agent-pill is-checking">Checking agent…</span>
                )}
                {printingAgent?.installed && (
                  <span className="psaved-agent-pill is-ok">
                    <span className="psaved-live-dot" aria-hidden="true" />
                    Printing agent working{printingAgent.version ? ` (v${printingAgent.version})` : ''}
                  </span>
                )}
                {printingAgent && !printingAgent.installed && (
                  <Link to="/home" className="psaved-agent-pill is-warn">
                    <span aria-hidden="true">⚠</span> Install agent
                  </Link>
                )}
              </div>
            </div>

            <div className="psaved-wa-block">
              <label className="psaved-wa-label" htmlFor="psaved-wa-input">Patient WhatsApp Number</label>
              <div className="psaved-wa-row">
                <div className="psaved-country-box">PAK</div>
                <div className="psaved-prefix-box">+92</div>
                <input
                  id="psaved-wa-input"
                  type="tel"
                  inputMode="numeric"
                  className="psaved-wa-input"
                  value={savedWhatsapp}
                  onChange={(e) => setSavedWhatsapp(e.target.value.replace(/[^\d-]/g, '').slice(0, 12))}
                  placeholder="Enter patient's WhatsApp number"
                />
              </div>
              <span className="psaved-wa-hint">PAKISTAN (+92)</span>
            </div>

            <div className="psaved-footer">
              <button
                type="button"
                className="btn-outline"
                onClick={() => { setSaved(null); if (!editCaseId) clearForm(); }}
              >
                Cancel
              </button>

              <div className="psaved-footer-right">
                {whatsappAgent === null && (
                  <span className="psaved-agent-pill is-checking">Checking WhatsApp…</span>
                )}
                {whatsappAgent?.installed && whatsappAgent.configured !== false && (
                  <span className="psaved-agent-pill is-ok">
                    <span className="psaved-live-dot" aria-hidden="true" />
                    WhatsApp agent working
                  </span>
                )}
                {whatsappAgent?.installed && whatsappAgent.configured === false && (
                  <Link to="/home" className="psaved-agent-pill is-warn">
                    ⚠ WhatsApp not configured
                  </Link>
                )}
                {whatsappAgent && !whatsappAgent.installed && (
                  <span className="psaved-agent-pill is-warn">
                    ⚠ WhatsApp agent is not installed <Link to="/home" className="psaved-install-link">How to install?</Link>
                  </span>
                )}
                <button
                  type="button"
                  className="psaved-show-slip-btn"
                  onClick={() => setSlipCaseId(saved.caseId)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="16" rx="2" /><line x1="7" y1="8" x2="17" y2="8" /><line x1="7" y1="12" x2="17" y2="12" /><line x1="7" y1="16" x2="13" y2="16" />
                  </svg>
                  Show Slip
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {slipCaseId && (
        <SlipPreviewModal
          caseId={slipCaseId}
          onClose={() => {
            setSlipCaseId(null);
            setSaved(null);
            if (!editCaseId) clearForm();
          }}
        />
      )}
      {showTestPanel && (
        <TestPanelModal
          rates={rates}
          packagePrices={new Map(selected.filter(t=>t.packageId).map(t=>[t.testId,t.price]))}
          initialQuery={panelQuery}
          lockedIds={new Set(selected.filter(t=>t.packageId).map(t=>t.testId))}
          selectedIds={new Set(selected.map((s) => s.testId))}
          onApply={applyTestPanelSelection}
          onClose={() => setShowTestPanel(false)}
        />
      )}
    </div>
  );
}
