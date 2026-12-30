// Shared Phase 1 types and helpers for the clinical screens
// (booking, Search, Results, Verification, WorkList, Critical).

export interface LookupItem { id: number; name: string }
export interface SignatureItem {
  id: number; slot_number: number; doctor_name: string | null;
  qualifications: string | null; position_in_report: string; is_active: number;
}
export interface Lookups {
  panelRates?: {panel_id:number;test_id:number;price:number}[];
  collectionPoints: LookupItem[];
  panels: (LookupItem & { is_cash_panel: number })[];
  consultants: LookupItem[];
  outsourceLabs?: LookupItem[];
  signatures: SignatureItem[];
  labSettings: { skip_verification: number; same_day_report_hours: number; default_panel_id?: number | null };
}

export interface CaseTestRow {
  sample_state?:string;
  parameters?:{name:string;result_value:string;units:string;flag:string;comments?:string}[];
  id: number; case_id: number; test_id: number; test_name: string; pattern: string;
  charges: number; discount: number; net: number; is_urgent: number;
  is_collected: number; status: string; result_value?: string | null; flag?: string;
}

export interface CaseRow {
  result_revision:number;
  id: number; case_id: string; created_at: string; due_at?: string | null;
  status: string; total: number; discount_percent: number; discount_amount: number;
  discount_reason?: string | null; net: number; paid: number; due_paid: number; balance: number;
  is_printed: number; is_verified: number; ref_by?: string | null;
  patient_id: number; mrn: string; patient_number: string; full_name: string;
  phone: string | null; whatsapp_no?: string | null; age: number | null; age_unit?: string | null;
  gender?: string | null; cnic?: string | null; email?: string | null; address?: string | null;
  passport?: string | null; flight?: string | null; ward?: string | null;
  collection_point?: string | null; panel?: string | null; consultant?: string | null;
  tests: CaseTestRow[];
  worklistStatus?: string;
}

export interface Filters {
  quick?: string;
  name: string; phone: string; caseId: string; dateFrom: string; dateTo: string;
  collectionPointId: string; panelId: string; status: string; consultantId: string;
  testId: string; payment: string; print: string; verify: string;
}

export const EMPTY_FILTERS: Filters = {
  quick: '',
  name: '', phone: '', caseId: '', dateFrom: '', dateTo: '',
  collectionPointId: '', panelId: '', status: 'ALL', consultantId: '',
  testId: '', payment: 'All', print: 'All', verify: 'All',
};

export function filtersToQuery(f: Filters): string {
  const q = new URLSearchParams();
  if (f.quick) q.set('quick', f.quick);
  if (f.name) q.set('name', f.name);
  if (f.phone) q.set('phone', f.phone);
  if (f.caseId) q.set('caseId', f.caseId);
  if (f.dateFrom) q.set('dateFrom', f.dateFrom);
  if (f.dateTo) q.set('dateTo', f.dateTo);
  if (f.collectionPointId) q.set('collectionPointId', f.collectionPointId);
  if (f.panelId) q.set('panelId', f.panelId);
  if (f.status && f.status !== 'ALL') q.set('status', f.status);
  if (f.consultantId) q.set('consultantId', f.consultantId);
  if (f.testId) q.set('testId', f.testId);
  if (f.payment && f.payment !== 'All') q.set('payment', f.payment);
  if (f.print && f.print !== 'All') q.set('print', f.print);
  if (f.verify && f.verify !== 'All') q.set('verify', f.verify);
  return q.toString();
}

export function money(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return Number.isFinite(v) ? v.toFixed(2) : '0.00';
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString();
}

export function flagLabel(flag: string | null | undefined): string {
  if (!flag) return 'NORMAL';
  if (flag === 'CRITICAL_LOW') return 'CRITICAL LOW';
  if (flag === 'CRITICAL_HIGH') return 'CRITICAL HIGH';
  return flag;
}

// Client-side flag preview (the server recomputes the authoritative flag on
// save, using the same ranges).
export function computeFlag(
  value: string, refMin: number | null, refMax: number | null,
  critMin: number | null, critMax: number | null,
): string {
  const v = Number(value);
  if (!Number.isFinite(v)) return '';
  if (critMin !== null && critMin !== undefined && v < critMin) return 'CRITICAL_LOW';
  if (critMax !== null && critMax !== undefined && v > critMax) return 'CRITICAL_HIGH';
  if (refMin !== null && refMin !== undefined && v < refMin) return 'LOW';
  if (refMax !== null && refMax !== undefined && v > refMax) return 'HIGH';
  return '';
}

export function rangeText(refMin: number | null, refMax: number | null, units: string | null): string {
  if (refMin === null || refMin === undefined || refMax === null || refMax === undefined) return '—';
  return `${refMin} – ${refMax}${units ? ` ${units}` : ''}`;
}

export interface SlipTest { id: number; testId: number; name: string; charges: number; discount: number; net: number; isUrgent: number; status: string }
export interface SlipData {
  lab: {
    name: string; slogan?: string | null; email?: string | null; phone?: string | null;
    website?: string | null; address?: string | null; timing?: string | null;
    // Lab Setting (§3.15) — Report/Slip tab settings, served with the data.
    defaultSlipTemplate?: number; defaultReportTemplate?: number;
    showHeader?: boolean; showFooter?: boolean; showSignature?: boolean;
    showContactInfo?: boolean; showBarcode?: boolean; printWithBalance?: boolean;
    marginTop?: number; marginBottom?: number; marginLeft?: number; marginRight?: number;
    headerHeight?: number; footerHeight?: number; reportFont?: string; reportFontSize?: number;
    printFooter?: string | null; logoUrl?: string | null;
  };
  case: { id: number; caseId: string; createdAt: string; dueAt?: string | null; status: string; specimen?: string | null; total: number; discountPercent: number; discountAmount: number; discountReason?: string | null; net: number; paid: number; duePaid: number; balance: number; isPrinted: number; isVerified: number };
  patient: { mrn: string; fullName: string; phone?: string | null; whatsappNo?: string | null; age: number | null; ageUnit?: string | null; gender?: string | null; cnic?: string | null; email?: string | null; address?: string | null };
  collectionPoint?: string | null; panel?: string | null; consultant?: string | null;
  tests: SlipTest[];
  printedBy?: string | null;
  reportUrl: string;
  qrDataUrl?: string;
  allowPrintWithBalance: boolean;
  printBlockedReason: string | null;
}
export interface ReportParameter { name: string; units?: string | null; refMin?: number | null; refMax?: number | null; value?: string | null; flag: string; comments?: string | null }
export interface ReportTest { id: number; testId: number; name: string; department?: string | null; pattern: string; status: string; parameters: ReportParameter[] }
export interface ReportData {
  lab: SlipData['lab'];
  case: { id: number; caseId: string; createdAt: string; dueAt?: string | null; status: string; specimen?: string | null; total: number; net: number; paid: number; duePaid: number; balance: number };
  patient: { mrn: string; patientNumber?: string | null; fullName: string; phone?: string | null; age: number | null; ageUnit?: string | null; gender?: string | null; cnic?: string | null; address?: string | null };
  collectionPoint?: string | null; panel?: string | null; consultant?: string | null;
  tests: ReportTest[];
  signatures: { id: number; doctorName: string; qualifications?: string | null; position: string; signatureImageUrl?: string | null }[];
  history: { id: number; parameter: string; value: string; flag: string; enteredAt: string; enteredBy?: string | null }[];
  pathologist: { name?: string | null; qualifications?: string | null; state: string };
  printedBy: string; printedAt: string; reportUrl: string; qrDataUrl?: string;
  ready: boolean; readyMessage: string;
  allowPrintWithBalance: boolean; printBlockedReason: string | null;
  footer: string;
}
export interface AgentStatus { whatsapp: { installed: boolean; detail?: string; connected?: boolean; configured?: boolean; reason?: string | null; version?: string | null }; printing: { installed: boolean; detail?: string; connected?: boolean; configured?: boolean; reason?: string | null; version?: string | null } }
export const PAYMENT_MODES = ['Cash', 'Bank', 'JazzCash', 'Easypaisa', 'Bank Account', 'Card', 'Cheque', 'Online'];

// Simple deterministic barcode (Code-39 style bars) drawn from the case ID
// digits — a visual barcode for the Patient Saved modal, generated locally.
export function Barcode({ value }: { value: string }) {
  const bars: { w: number; gap: boolean }[] = [];
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    bars.push({ w: 1 + (code % 3), gap: false });
    bars.push({ w: 1 + ((code >> 2) % 2), gap: true });
  }
  let x = 0;
  const rects = bars.map((b, i) => {
    const el = b.gap ? null : <rect key={i} x={x} y={0} width={b.w * 2} height={44} fill="#111" />;
    x += b.w * 2 + 2;
    return el;
  });
  return (
    <div className="barcode">
      <svg width={x} height={44} aria-label={`Barcode ${value}`}>{rects}</svg>
      <div className="barcode-text">{value}</div>
    </div>
  );
}

/** Auto-formats Pakistani mobile numbers as 0300-0000000 while typing or pasting. */
export function formatPkPhone(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('92') && digits.length >= 12) {
    digits = `0${digits.slice(2)}`;
  }
  digits = digits.slice(0, 11);
  if (digits.length > 4) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return digits;
}

/** Auto-formats Pakistani CNIC numbers as 32203-1234567-8 while typing or pasting. */
export function formatCnic(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 13);
  if (digits.length > 12) return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
  if (digits.length > 5) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return digits;
}

export function isValidPkPhone(v: string): boolean {
  return /^03\d{2}-\d{7}$/.test(v.trim());
}

export function isValidCnic(v: string): boolean {
  return /^\d{5}-\d{7}-\d$/.test(v.trim());
}

