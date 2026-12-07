// Lab Setting (§3.15): three tabs — Lab Setting, Slip Setting,
// Report Setting — every field saves and persists. Logo upload is a
// real file upload (PNG/JPG, max 2 MB) shown in the dashboard banner
// and in slip/report headers. Message templates support the
// {patient_name} {age_gender} {total_bill} {discount} {net_bill}
// {paid} {balance} {report_link} placeholders.
import { useEffect, useState } from 'react';
import { ApiError, api, getActiveApiBase, uploadFile } from '../api';
import { formatPkPhone } from '../clinical';
import {
  DEFAULT_TEXT_SCALE, DEFAULT_UI_SCALE, MAX_TEXT_SCALE, MAX_UI_SCALE,
  MIN_TEXT_SCALE, MIN_UI_SCALE, autoAdjustDisplay, getTextScale, getUiScale,
  setTextScale, setUiScale,
} from '../display';
import { Modal, PageMessages } from './admin-common';

interface LabForm {
  name: string; slogan: string; email: string; phone: string; website: string;
  address: string; timing: string; printFooter: string; logoUrl: string | null;
  resultWhatsappEnable: boolean; receptionWhatsappEnable: boolean;
  skipVerification: boolean; sameDayReportHours: number;
  operatorDiscountLimit: number; allowPrintWithBalance: boolean;
  sendMessageToOwner: boolean; sendMessageToConsultant: boolean;
  welcomeMessage: string; reportReadyMessage: string;
  defaultSlipTemplate: number; defaultReportTemplate: number;
  showHeader: boolean; showFooter: boolean; showSignature: boolean; showContactInfo: boolean;
  marginTop: number; marginBottom: number; marginLeft: number; marginRight: number;
  headerHeight: number; footerHeight: number; reportFont: string; reportFontSize: number;
  printWithBalance: boolean; showBarcode: boolean; defaultPanelId: number | null;
  thermalSlip: boolean; enablePhlebotomy: boolean;
}

const PLACEHOLDERS = '{patient_name} {age_gender} {total_bill} {discount} {net_bill} {paid} {balance} {report_link}';

export default function LabSetting() {
  const [tab, setTab] = useState<'lab' | 'slip' | 'report' | 'display'>('lab');
  const [uiScale, setUiScaleState] = useState<number>(() => getUiScale());
  const [textScale, setTextScaleState] = useState<number>(() => getTextScale());
  const [autoInfo, setAutoInfo] = useState<string>('');
  const [form, setForm] = useState<LabForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showTemplate, setShowTemplate] = useState<'slip' | 'report' | null>(null);
  const [panels, setPanels] = useState<{ id: number; name: string }[]>([]);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<LabForm>('/lab-settings/full');
      setForm(d);
      const p = await api.get<{ panels: { id: number; name: string }[] }>('/panels');
      setPanels(p.panels);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load lab settings.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  const setF = (patch: Partial<LabForm>) => setForm((f) => (f ? { ...f, ...patch } : f));

  async function save() {
    if (!form) return;
    if (!form.name.trim()) { setError('Lab Name is required.'); return; }
    setBusy(true); setError('');
    try {
      const d = await api.put<{ message: string; lab: LabForm }>('/lab-settings/full', {
        name: form.name.trim(), slogan: form.slogan, email: form.email, phone: form.phone,
        website: form.website, address: form.address, timing: form.timing, printFooter: form.printFooter,
        result_whatsapp_enable: form.resultWhatsappEnable,
        reception_whatsapp_enable: form.receptionWhatsappEnable,
        skip_verification: form.skipVerification,
        same_day_report_hours: form.sameDayReportHours,
        operator_discount_limit: form.operatorDiscountLimit,
        allow_print_with_balance: form.allowPrintWithBalance,
        send_message_to_owner: form.sendMessageToOwner,
        send_message_to_consultant: form.sendMessageToConsultant,
        welcome_message: form.welcomeMessage, report_ready_message: form.reportReadyMessage,
        default_slip_template: form.defaultSlipTemplate,
        default_report_template: form.defaultReportTemplate,
        show_header: form.showHeader, show_footer: form.showFooter,
        show_signature: form.showSignature, show_contact_info: form.showContactInfo,
        margin_top: form.marginTop, margin_bottom: form.marginBottom,
        margin_left: form.marginLeft, margin_right: form.marginRight,
        header_height: form.headerHeight, footer_height: form.footerHeight,
        report_font: form.reportFont, report_font_size: form.reportFontSize,
        print_with_balance: form.printWithBalance, show_barcode: form.showBarcode,
        default_panel_id: form.defaultPanelId, thermal_slip: form.thermalSlip,
        enable_phlebotomy: form.enablePhlebotomy,
      });
      setToast(d.message);
      setForm(d.lab);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save lab settings.');
    } finally { setBusy(false); }
  }

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) {
      setError('Only PNG and JPG images are allowed.'); return;
    }
    if (file.size > 2 * 1024 * 1024) { setError('Logo must be 2 MB or smaller.'); return; }
    setBusy(true); setError('');
    try {
      const fd = new FormData();
      fd.append('logo', file);
      const d = await uploadFile<{ message: string; logoUrl: string }>('/lab-settings/logo', fd);
      setToast(d.message);
      setF({ logoUrl: d.logoUrl });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not upload the logo.');
    } finally { setBusy(false); }
  }

  if (loading) return <div><h2>Lab Setting</h2><p>Loading lab settings…</p></div>;
  if (!form) return <div><h2>Lab Setting</h2><PageMessages toast={toast} error={error || 'Could not load lab settings.'} /></div>;

  const logoSrc = form.logoUrl ? (form.logoUrl.startsWith('http') ? form.logoUrl : `${getActiveApiBase()}${form.logoUrl}`) : null;

  return (
    <div>
      <h2>Lab Setting</h2>
      <PageMessages toast={toast} error={error} />
      <div className="login-tabs" role="tablist">
        <button type="button" className={`tab${tab === 'lab' ? ' active' : ''}`} onClick={() => setTab('lab')}>Lab Setting</button>
        <button type="button" className={`tab${tab === 'slip' ? ' active' : ''}`} onClick={() => setTab('slip')}>Slip Setting</button>
        <button type="button" className={`tab${tab === 'report' ? ' active' : ''}`} onClick={() => setTab('report')}>Report Setting</button>
        <button type="button" className={`tab${tab === 'display' ? ' active' : ''}`} onClick={() => setTab('display')}>Display</button>
      </div>

      {tab === 'lab' && (
        <div className="card form-section">
          <div className="form-grid">
            <label>Lab Name*
              <input value={form.name} onChange={(e) => setF({ name: e.target.value })} />
            </label>
            <label>Slogan
              <input value={form.slogan || ''} onChange={(e) => setF({ slogan: e.target.value })} />
            </label>
            <label>Email
              <input value={form.email || ''} onChange={(e) => setF({ email: e.target.value })} />
            </label>
            <label>Phone
              <input type="tel" inputMode="numeric" value={form.phone || ''} onChange={(e) => setF({ phone: formatPkPhone(e.target.value) })} placeholder="0300-0000000" maxLength={12} />
            </label>
            <label>Website
              <input value={form.website || ''} onChange={(e) => setF({ website: e.target.value })} />
            </label>
            <label>Address
              <input value={form.address || ''} onChange={(e) => setF({ address: e.target.value })} />
            </label>
            <label>Timing
              <input value={form.timing || ''} onChange={(e) => setF({ timing: e.target.value })} placeholder="e.g. 9:00 AM – 9:00 PM" />
            </label>
            <label>Print Footer
              <input value={form.printFooter || ''} onChange={(e) => setF({ printFooter: e.target.value })} />
            </label>
            <label>Default Panel
              <select value={form.defaultPanelId ?? ''} onChange={(e) => setF({ defaultPanelId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">None</option>
                {panels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          </div>
          <label>Logo Upload
            <input type="file" accept="image/png,image/jpeg" onChange={(e) => void uploadLogo(e.target.files?.[0])} />
            <span className="muted small">PNG/JPG, max 2 MB — shown in the dashboard banner and on slips/reports.</span>
          </label>
          {logoSrc && <img src={logoSrc} alt="Lab logo" style={{ maxHeight: 60 }} />}
          <div className="form-grid">
            <label className="checkbox-row"><input type="checkbox" checked={form.resultWhatsappEnable} onChange={(e) => setF({ resultWhatsappEnable: e.target.checked })} /> Result WhatsApp Enable</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.receptionWhatsappEnable} onChange={(e) => setF({ receptionWhatsappEnable: e.target.checked })} /> Reception WhatsApp Enable</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.skipVerification} onChange={(e) => setF({ skipVerification: e.target.checked })} /> Skip Verification</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.enablePhlebotomy} onChange={(e) => setF({ enablePhlebotomy: e.target.checked })} /> Enable Phlebotomy (home sample collection: booking shows the home-collection fields and uncollected samples appear on the Phlebotomy screen)</label>
            <label>Same Day Report Hours
              <input type="number" min={0} value={form.sameDayReportHours} onChange={(e) => setF({ sameDayReportHours: Number(e.target.value) })} />
            </label>
            <label>Operator Discount Limit (%)
              <input type="number" min={0} max={100} step="0.01" value={form.operatorDiscountLimit ?? 100} onChange={(e) => setF({ operatorDiscountLimit: Number(e.target.value) })} />
            </label>
            <label className="checkbox-row"><input type="checkbox" checked={form.allowPrintWithBalance} onChange={(e) => setF({ allowPrintWithBalance: e.target.checked })} /> Allow Print With Balance</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.sendMessageToOwner} onChange={(e) => setF({ sendMessageToOwner: e.target.checked })} /> Send Message To Owner</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.sendMessageToConsultant} onChange={(e) => setF({ sendMessageToConsultant: e.target.checked })} /> Send Message To Consultant</label>
          </div>
          <label>Welcome Message
            <textarea rows={3} value={form.welcomeMessage || ''} onChange={(e) => setF({ welcomeMessage: e.target.value })} />
            <span className="muted small">Placeholders: {PLACEHOLDERS}</span>
          </label>
          <label>Report Ready Message
            <textarea rows={3} value={form.reportReadyMessage || ''} onChange={(e) => setF({ reportReadyMessage: e.target.value })} />
            <span className="muted small">Placeholders: {PLACEHOLDERS}</span>
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
          </div>
        </div>
      )}

      {tab === 'slip' && (
        <div className="card form-section">
          <label>Default Slip Template
            <select value={form.defaultSlipTemplate} onChange={(e) => setF({ defaultSlipTemplate: Number(e.target.value) })}>
              <option value={1}>Template 1 — Lab Copy + Patient Copy (2 pages)</option>
              <option value={2}>Template 2 — Patient Copy only (1 page)</option>
            </select>
          </label>
          <p>
            <button type="button" className="btn-outline" onClick={() => setShowTemplate('slip')}>Show Template</button>
          </p>
          <div className="form-grid">
            <label className="checkbox-row"><input type="checkbox" checked={form.thermalSlip} onChange={(e) => setF({ thermalSlip: e.target.checked })} /> Thermal Slip (print slips on an 80 mm thermal receipt printer instead of A4)</label>
          </div>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
          </div>
        </div>
      )}

      {tab === 'report' && (
        <div className="card form-section">
          <label>Default Report Template
            <select value={form.defaultReportTemplate} onChange={(e) => setF({ defaultReportTemplate: Number(e.target.value) })}>
              <option value={1}>Template 1 — Standard report</option>
              <option value={2}>Template 2 — Compact report</option>
            </select>
          </label>
          <p>
            <button type="button" className="btn-outline" onClick={() => setShowTemplate('report')}>Show Template</button>
          </p>
          <div className="form-grid">
            <label className="checkbox-row"><input type="checkbox" checked={form.showHeader} onChange={(e) => setF({ showHeader: e.target.checked })} /> Show Header</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.showFooter} onChange={(e) => setF({ showFooter: e.target.checked })} /> Show Footer</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.showSignature} onChange={(e) => setF({ showSignature: e.target.checked })} /> Show Signature</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.showContactInfo} onChange={(e) => setF({ showContactInfo: e.target.checked })} /> Show Contact Info</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.printWithBalance} onChange={(e) => setF({ printWithBalance: e.target.checked })} /> Print With Balance</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.showBarcode} onChange={(e) => setF({ showBarcode: e.target.checked })} /> Show Barcode</label>
            <label>Margin Top (inches)
              <input type="number" min={0} step="0.1" value={form.marginTop} onChange={(e) => setF({ marginTop: Number(e.target.value) })} />
            </label>
            <label>Margin Bottom (inches)
              <input type="number" min={0} step="0.1" value={form.marginBottom} onChange={(e) => setF({ marginBottom: Number(e.target.value) })} />
            </label>
            <label>Margin Left (inches)
              <input type="number" min={0} step="0.1" value={form.marginLeft} onChange={(e) => setF({ marginLeft: Number(e.target.value) })} />
            </label>
            <label>Margin Right (inches)
              <input type="number" min={0} step="0.1" value={form.marginRight} onChange={(e) => setF({ marginRight: Number(e.target.value) })} />
            </label>
            <label>Header Height (inches)
              <input type="number" min={0} step="0.1" value={form.headerHeight} onChange={(e) => setF({ headerHeight: Number(e.target.value) })} />
            </label>
            <label>Footer Height (inches)
              <input type="number" min={0} step="0.1" value={form.footerHeight} onChange={(e) => setF({ footerHeight: Number(e.target.value) })} />
            </label>
            <label>Font
              <select value={form.reportFont} onChange={(e) => setF({ reportFont: e.target.value })}>
                <option value="Arial">Arial</option>
                <option value="Helvetica">Helvetica</option>
                <option value="Times">Times</option>
                <option value="Courier">Courier</option>
              </select>
            </label>
            <label>Font Size (pt)
              <input type="number" min={8} max={16} value={form.reportFontSize} onChange={(e) => setF({ reportFontSize: Number(e.target.value) })} />
            </label>
          </div>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
          </div>
        </div>
      )}

      {tab === 'display' && (
        <div className="card form-section">
          <h3>Display &amp; UI Zoom</h3>
          <p className="muted small">
            Adjust the interface size for your monitor, laptop, or mobile screen. Changes apply immediately and are saved on this device.
          </p>
          <div className="display-zoom-box">
            <div className="display-zoom-header">
              <span className="display-zoom-label">Current Zoom</span>
              <strong className="display-zoom-badge">{uiScale}%</strong>
            </div>
            <div className="display-zoom-controls">
              <button
                type="button"
                className="btn-outline"
                disabled={uiScale <= MIN_UI_SCALE}
                onClick={() => setUiScaleState(setUiScale(uiScale - 5))}
              >
                − Zoom Out
              </button>
              <input
                type="range"
                min={MIN_UI_SCALE}
                max={MAX_UI_SCALE}
                step={5}
                value={uiScale}
                onChange={(e) => setUiScaleState(setUiScale(Number(e.target.value)))}
                aria-label="UI Zoom percentage"
                className="display-zoom-slider"
              />
              <button
                type="button"
                className="btn-outline"
                disabled={uiScale >= MAX_UI_SCALE}
                onClick={() => setUiScaleState(setUiScale(uiScale + 5))}
              >
                + Zoom In
              </button>
              <button
                type="button"
                className="btn-outline"
                onClick={() => {
                  setUiScaleState(setUiScale(DEFAULT_UI_SCALE));
                  setToast(`Display zoom reset to ${DEFAULT_UI_SCALE}%.`);
                }}
              >
                Reset ({DEFAULT_UI_SCALE}%)
              </button>
            </div>
            <div className="chip-row">
              {[
                { label: '70% (Ultra Compact)', value: 70 },
                { label: '75% (Default)', value: 75 },
                { label: '85% (Small Screen)', value: 85 },
                { label: '95% (Medium)', value: 95 },
                { label: '100% (Standard)', value: 100 },
                { label: '110% (Large)', value: 110 },
              ].map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`chip${uiScale === preset.value ? ' chip-active' : ''}`}
                  onClick={() => setUiScaleState(setUiScale(preset.value))}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'display' && (
        <div className="card form-section">
          <h3>Text Size</h3>
          <p className="muted small">
            Adjust font readability across all screens, tables, forms, and menus without changing layout spacing.
          </p>
          <div className="display-zoom-box">
            <div className="display-zoom-header">
              <span className="display-zoom-label">Current Text Size</span>
              <strong className="display-zoom-badge">{textScale}%</strong>
            </div>
            <div className="display-zoom-controls">
              <button
                type="button"
                className="btn-outline"
                disabled={textScale <= MIN_TEXT_SCALE}
                onClick={() => setTextScaleState(setTextScale(textScale - 5))}
              >
                A− Smaller
              </button>
              <input
                type="range"
                min={MIN_TEXT_SCALE}
                max={MAX_TEXT_SCALE}
                step={5}
                value={textScale}
                onChange={(e) => setTextScaleState(setTextScale(Number(e.target.value)))}
                aria-label="Text size percentage"
                className="display-zoom-slider"
              />
              <button
                type="button"
                className="btn-outline"
                disabled={textScale >= MAX_TEXT_SCALE}
                onClick={() => setTextScaleState(setTextScale(textScale + 5))}
              >
                A+ Larger
              </button>
              <button
                type="button"
                className="btn-outline"
                onClick={() => {
                  setTextScaleState(setTextScale(DEFAULT_TEXT_SCALE));
                  setToast(`Text size reset to ${DEFAULT_TEXT_SCALE}%.`);
                }}
              >
                Reset ({DEFAULT_TEXT_SCALE}%)
              </button>
            </div>
            <div className="chip-row">
              {[
                { label: '90% (Compact)', value: 90 },
                { label: '100% (Default)', value: 100 },
                { label: '110% (Comfortable)', value: 110 },
                { label: '120% (Large)', value: 120 },
                { label: '130% (Extra Large)', value: 130 },
              ].map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`chip${textScale === preset.value ? ' chip-active' : ''}`}
                  onClick={() => setTextScaleState(setTextScale(preset.value))}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="display-auto-box">
            <div>
              <strong>Smart Screen Auto-Adjust</strong>
              <p className="muted small" style={{ margin: '0.2rem 0 0' }}>
                Automatically detects your screen resolution &amp; pixel density and sets the best UI zoom and text size.
              </p>
              {autoInfo && <p className="ok small" style={{ margin: '0.35rem 0 0' }}>{autoInfo}</p>}
            </div>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                const res = autoAdjustDisplay();
                setUiScaleState(res.uiScale);
                setTextScaleState(res.textScale);
                setAutoInfo(res.summary);
                setToast(res.summary);
              }}
            >
              ✨ Auto Detect &amp; Adjust
            </button>
          </div>
        </div>
      )}

      {showTemplate === 'slip' && (
        <Modal title={`Slip Template ${form.defaultSlipTemplate}`}>
          <p><strong>Template 1</strong> prints two copies on two pages: a LAB COPY followed by a PATIENT COPY, each with the lab header, patient details, test table, billing, QR “Track Online” and the case barcode.</p>
          <p><strong>Template 2</strong> prints only the PATIENT COPY on one page — same content, no Lab Copy page.</p>
          <p className="muted">Current default: Template {form.defaultSlipTemplate}.</p>
          <div className="form-actions">
            <button type="button" className="btn-outline" onClick={() => setShowTemplate(null)}>Close</button>
          </div>
        </Modal>
      )}
      {showTemplate === 'report' && (
        <Modal title={`Report Template ${form.defaultReportTemplate}`}>
          <p><strong>Template 1 (Standard)</strong>: lab header with logo, PATIENT REPORT heading, patient details, one table per test (Parameter / Result / Units / Reference Range / Flag), history, doctor signatures in their chosen positions, pathologist line, footer, “Printed by” line, QR code and barcode.</p>
          <p><strong>Template 2 (Compact)</strong>: same content with tighter spacing and smaller margins.</p>
          <p className="muted">Header, footer, signature and contact-info sections follow the toggles on this tab; margins follow the values above.</p>
          <div className="form-actions">
            <button type="button" className="btn-outline" onClick={() => setShowTemplate(null)}>Close</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
