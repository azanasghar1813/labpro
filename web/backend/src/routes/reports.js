// Phase 2 billing & reports APIs under /api/v2 — Pay Dues, slip/report
// preview data, server-side slip/report/Summary PDFs, /reports list, and
// the desktop-agent probes (WhatsApp 127.0.0.1:3001, Printing
// localhost:59160).
//
// PDFs are generated ON THE SERVER with pdfkit (pure JS — no browser, no
// desktop agent). This is the deliberate fix for the original's defects
// #1–3 (slip Download, report Save PDF and Print all failed because they
// depended on the desktop agent). A PDF download works with no agent
// running at all.
//
// SECURITY FIX (PDF §5 #16, applied here, not later): the slip NEVER
// prints the patient's online-report login (Patient Number + Password).
// Access to the online report is via the QR code link only. The slip
// also never reproduces the original's typos (§5 #17: "Mubeen Dignostic",
// duplicated "** LAB COPY **" line).
//
// Printing-agent note (PDF §4.3, pinned in Phase 4): the vendor's
// print-job endpoint was never documented, so our own Electron Printing
// Agent defines the contract — POST /print on localhost:59160 with
// {type, pdfBase64, format, copies, caseId, labCopy} — and this backend
// matches it exactly (see offline-pc-app/printing-agent/README.md).
// The agent's real response is always reported, never a fake success.
const express = require('express');
const crypto = require('crypto');
const { writeOutbox, writeCaseOutbox } = require('../outbox');
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const bwipjs = require('bwip-js');
const config = require('../config');
const { pool } = require('../db');
const { authenticate, loadPermissions, requirePermission, requireAnyPermission } = require('../middleware/auth');

const { released, visit } = require('../lib/workflow');
const router = express.Router();
function releaseBlock(c) {
  return released(c) ? null : 'Report pending review or unavailable.';
}

// Resolve a case by its public string case_id (for QR-code / online-report access).
async function loadCasePublicByCaseId(caseId) {
  const [rows] = await pool.query(
    `SELECT c.*, p.id AS patient_id, p.mrn, p.patient_number, p.full_name, p.phone,
            p.whatsapp_no, p.age, p.age_unit, p.gender, p.cnic, p.email, p.address,
            cp.name AS collection_point, pn.name AS panel, co.name AS consultant,
            s.doctor_name AS signature_doctor, s.qualifications AS signature_qualifications
     FROM cases c
     JOIN patients p ON p.id = c.patient_id
     LEFT JOIN collection_points cp ON cp.id = c.collection_point_id
     LEFT JOIN panels pn ON pn.id = c.panel_id
     LEFT JOIN consultants co ON co.id = c.consultant_id
     LEFT JOIN signatures s ON s.id = c.signature_id
     WHERE c.case_id = ?
     LIMIT 1`,
    [String(caseId || '').trim()],
  );
  return visit(rows[0]) || null;
}

async function sendReportPdf(res, data, c, query) {
  const opts = {
    showHeader: query.showHeader !== undefined ? query.showHeader !== '0' : data.lab.showHeader,
    showFooter: query.showFooter !== undefined ? query.showFooter !== '0' : data.lab.showFooter,
    showSignature: query.showSignature !== undefined ? query.showSignature !== '0' : data.lab.showSignature,
    showStamps: query.showStamps === '1',
    showHistory: query.showHistory !== '0',
  };
  const pdf = await buildReportPdf(data, opts);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="report-${c.case_id}.pdf"`);
  res.setHeader('Content-Length', pdf.length);
  res.send(pdf);
}

// Cryptographic HMAC token per case so QR links cannot be guessed by
// incrementing Case IDs. Uses config.jwt.secret (22-char base64url = 132 bits).
function signReportToken(caseId) {
  return crypto
    .createHmac('sha256', config.jwt.secret)
    .update(`online-report:${String(caseId)}`)
    .digest('base64url')
    .slice(0, 22);
}

function verifyReportToken(caseId, token) {
  if (!token || typeof token !== 'string') return false;
  const expected = signReportToken(caseId);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(token.trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Public QR-code / online-report endpoints (no login required, protected by
// per-case cryptographic HMAC token so nobody can guess another patient's URL).
router.get('/public/online-report/:caseId', async (req, res, next) => {
  try {
    const c = await loadCasePublicByCaseId(req.params.caseId);
    if (!c) return res.status(404).json({ error: 'Not Found', message: 'Report not found for this Case ID.' });
    if (!verifyReportToken(c.case_id, req.query.token)) {
      return res.status(400).json({
        error: 'Invalid Report Link',
        message: 'Invalid or missing security token. Please scan the QR code printed on your slip or report.',
      });
    }
    const lab = await loadLab(c.lab_id);
    if (releaseBlock(c)) return res.status(409).json({message:releaseBlock(c)});
    const tests = await loadCaseTests(c.id);
    res.json(await reportData(lab, c, tests, 'Online Portal'));
  } catch (err) { next(err); }
});

router.get('/public/online-report/:caseId/pdf', async (req, res, next) => {
  try {
    const c = await loadCasePublicByCaseId(req.params.caseId);
    if (!c) return res.status(404).json({ error: 'Not Found', message: 'Report not found for this Case ID.' });
    if (!verifyReportToken(c.case_id, req.query.token)) {
      return res.status(400).json({
        error: 'Invalid Report Link',
        message: 'Invalid or missing security token. Please scan the QR code printed on your slip or report.',
      });
    }
    const lab = await loadLab(c.lab_id);
    if (releaseBlock(c)) return res.status(409).json({message:releaseBlock(c)});
    const tests = await loadCaseTests(c.id);
    const data = await reportData(lab, c, tests, 'Online Portal');
    if (!data.ready) return res.status(400).json({ error: 'Bad Request', message: 'No Test Ready to Print' });
    await sendReportPdf(res, data, c, req.query);
  } catch (err) { next(err); }
});

router.use(authenticate, loadPermissions);

const PAYMENT_MODES = ['Cash', 'Bank', 'JazzCash', 'Easypaisa', 'Bank Account', 'Card', 'Cheque', 'Online'];
const AGENT_TIMEOUT_MS = 2000;

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function bad(res, message) { return res.status(400).json({ error: 'Bad Request', message }); }
function money(n) { return `Rs ${Number(n || 0).toFixed(2)}`; }
function fmtDT(d) {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
}

// Public web-app origin used for the "Track Online" QR link on slips and
// reports. Defaults to the frontend preview origin; set PUBLIC_APP_URL in
// .env for any other deployment.
function reportUrl(caseId) {
  const base = (config.publicAppUrl || 'http://localhost:4173').replace(/\/$/, '');
  const token = signReportToken(caseId);
  return `${base}/online-report?case=${encodeURIComponent(caseId)}&token=${encodeURIComponent(token)}`;
}

// ---- shared loaders --------------------------------------------------------

// Resolve a case by numeric id or by case_id string, scoped to the
// caller's lab. Returns null when not found / not this lab's case.
async function loadCase(param, labId) {
  const [rows] = await pool.query(
    `SELECT c.*, p.id AS patient_id, p.mrn, p.patient_number, p.full_name, p.phone,
            p.whatsapp_no, p.age, p.age_unit, p.gender, p.cnic, p.email, p.address,
            cp.name AS collection_point, pn.name AS panel, co.name AS consultant,
            s.doctor_name AS signature_doctor, s.qualifications AS signature_qualifications
     FROM cases c
     JOIN patients p ON p.id = c.patient_id
     LEFT JOIN collection_points cp ON cp.id = c.collection_point_id
     LEFT JOIN panels pn ON pn.id = c.panel_id
     LEFT JOIN consultants co ON co.id = c.consultant_id
     LEFT JOIN signatures s ON s.id = c.signature_id
     WHERE (c.id = ? OR c.case_id = ?) AND c.lab_id = ?`,
    [param, param, labId],
  );
  return visit(rows[0]) || null;
}

async function loadLab(labId) {
  const [[lab]] = await pool.query('SELECT * FROM labs WHERE id = ?', [labId]);
  // Fallback row when the lab is missing (never happens in practice).
  return lab || { name: 'Tayyaba Medical Centre & Clinical Laboratory', phone: '0300-6761503', allow_print_with_balance: 1, show_header: 1, show_footer: 1, show_signature: 1, show_contact_info: 1, show_barcode: 1, print_with_balance: 1, default_slip_template: 1, default_report_template: 1, margin_top: 0.5, margin_bottom: 0.5, margin_left: 0.5, margin_right: 0.5, report_font_size: 11, thermal_slip: 0 };
}

// Lab settings shared by slip/report JSON + PDFs (§3.15 Report/Slip tabs).
function labSettings(lab) {
  return {
    defaultSlipTemplate: lab.default_slip_template ?? 1,
    defaultReportTemplate: lab.default_report_template ?? 1,
    showHeader: lab.show_header !== 0,
    showFooter: lab.show_footer !== 0,
    showSignature: lab.show_signature !== 0,
    showContactInfo: lab.show_contact_info !== 0,
    showBarcode: lab.show_barcode !== 0,
    printWithBalance: true,
    marginTop: lab.margin_top === null || lab.margin_top === undefined ? 0.5 : Number(lab.margin_top),
    marginBottom: lab.margin_bottom === null || lab.margin_bottom === undefined ? 0.5 : Number(lab.margin_bottom),
    marginLeft: lab.margin_left === null || lab.margin_left === undefined ? 0.5 : Number(lab.margin_left),
    marginRight: lab.margin_right === null || lab.margin_right === undefined ? 0.5 : Number(lab.margin_right),
    headerHeight: lab.header_height === null || lab.header_height === undefined ? 0.8 : Number(lab.header_height),
    footerHeight: lab.footer_height === null || lab.footer_height === undefined ? 0.6 : Number(lab.footer_height),
    reportFont: lab.report_font || 'Arial',
    reportFontSize: lab.report_font_size || 11,
    printFooter: lab.print_footer || null,
    logoUrl: lab.logo_path ? `/uploads/${lab.logo_path}` : null,
  };
}
function labPublic(lab) {
  return {
    name: lab.name, slogan: lab.slogan, email: lab.email, phone: lab.phone,
    website: lab.website, address: lab.address, timing: lab.timing,
    ...labSettings(lab),
  };
}

async function loadCaseTests(caseDbId) {
  const [tests] = await pool.query(
    `SELECT ct.id, ct.test_id, ct.charges, ct.discount, ct.net, ct.is_urgent,
            ct.is_collected, ct.sample_state, ct.status, ct.result_value, ct.flag, ct.result_comments,
            t.name AS test_name, t.report_heading, t.pattern, t.ref_min_female,t.ref_max_female,t.ref_min, t.ref_max,
            t.min_critical, t.max_critical, t.ref_units, d.name AS department
     FROM case_tests ct
     JOIN tests t ON t.id = ct.test_id
     LEFT JOIN departments d ON d.id = t.department_id
     WHERE ct.case_id = ? ORDER BY ct.id`,
    [caseDbId],
  );
  return tests;
}

async function slipData(lab, c, tests, operatorName) {
  const qrDataUrl = await QRCode.toDataURL(reportUrl(c.case_id), { width: 180, margin: 1 });
  return {
    lab: labPublic(lab),
    case: {
      id: c.id, caseId: c.case_id, createdAt: c.created_at, dueAt: c.due_at, status: c.status,
      specimen: c.specimen || 'Taken in Lab',
      total: Number(c.total), discountPercent: Number(c.discount_percent), discountAmount: Number(c.discount_amount),
      discountReason: c.discount_reason, net: Number(c.net), paid: Number(c.paid),
      duePaid: Number(c.due_paid), balance: Number(c.balance),
      isPrinted: c.is_printed, isVerified: c.is_verified,
    },
    patient: {
      mrn: c.mrn, fullName: c.full_name, phone: c.phone, whatsappNo: c.whatsapp_no,
      age: c.age, ageUnit: c.age_unit, gender: c.gender, cnic: c.cnic, email: c.email, address: c.address,
    },
    collectionPoint: c.collection_point, panel: c.panel, consultant: c.consultant,
    tests: tests.map((t) => ({
      id: t.id, testId: t.test_id, name: t.test_name, charges: Number(t.charges),
      discount: Number(t.discount), net: Number(t.net), isUrgent: t.is_urgent, status: t.status,
    })),
    printedBy: operatorName || 'Admin',
    reportUrl: reportUrl(c.case_id),
    qrDataUrl,
    allowPrintWithBalance: true,
    printBlockedReason: null,
    // Deliberately absent: the patient's online-report password. The slip
    // must never print it (§5 #16); access is via the QR link only.
  };
}

// Report data: every test with its saved parameters (Collection tests) or
// its single result, flags, the case's signature doctor, and the active
// signature doctors for the signature block. `ready` is false (with the
// original's "No Test Ready to Print" message) until at least one test
// has a saved result.
async function reportData(lab, c, tests, operatorName) {
  const outTests = [];
  let anyResult = false;
  for (const t of tests) {
    if (t.printable === 0) continue;
    let handledCollection = false;
    if (t.pattern === 'Collection') {
      const [params] = await pool.query(
        `SELECT st.id, st.name, st.units, st.ref_min_female, st.ref_max_female, st.ref_min, st.ref_max, st.min_critical, st.max_critical,
                st.printable_range, st.display_number, r.result_value, r.flag, r.comments
         FROM sub_tests st
         LEFT JOIN case_results r ON r.sub_test_id = st.id AND r.case_test_id = ?
         WHERE st.test_id = ? AND st.printable = 1 ORDER BY st.display_number`,
        [t.id, t.test_id],
      );
      if (params.length > 0) {
        handledCollection = true;
        if (c.gender === 'Female') {
          for (const p of params) {
            if (p.ref_min_female != null || p.ref_max_female != null) {
              p.ref_min = p.ref_min_female ?? p.ref_min;
              p.ref_max = p.ref_max_female ?? p.ref_max;
              p.printable_range = null;
            }
          }
        }
        const rows = params.map((p) => ({
          name: p.name, units: p.units, refMin: p.ref_min === null ? null : Number(p.ref_min),
          refMax: p.ref_max === null ? null : Number(p.ref_max),
          printableRange: p.printable_range || null,
          value: p.result_value ?? null, flag: p.flag || '', comments: p.comments || null,
        }));
        if (rows.some((r) => r.value !== null && r.value !== '')) anyResult = true;
        outTests.push({
          id: t.id, testId: t.test_id, name: t.report_heading || t.test_name, department: t.department,
          pattern: t.pattern, status: t.status, parameters: rows,
        });
      }
    }
    if (!handledCollection) {
      if (c.gender==='Female') {
        t.ref_min=t.ref_min_female ?? t.ref_min;
        t.ref_max=t.ref_max_female ?? t.ref_max;
      }
      if (t.result_value !== null && t.result_value !== '') anyResult = true;
      outTests.push({
        id: t.id, testId: t.test_id, name: t.report_heading || t.test_name, department: t.department,
        pattern: t.pattern, status: t.status,
        parameters: [{
          name: t.test_name, units: t.ref_units, refMin: t.ref_min === null ? null : Number(t.ref_min),
          refMax: t.ref_max === null ? null : Number(t.ref_max),
          value: t.result_value ?? null, flag: t.flag || '', comments: t.result_comments || null,
        }],
      });
    }
  }
  // Staff drafts never include signatures, patient links or verification text.
  if (!released(c)) {
    const steps = new Map(tests.map(t => {
      let step;
      if (t.sample_state === 'WAITING' && t.is_collected) step = 'Check collection record in Phlebotomy';
      else if (t.sample_state === 'WAITING') step = 'Collect sample in Phlebotomy';
      else if (t.sample_state === 'REJECTED') step = 'Recollect sample in Phlebotomy';
      else if (t.sample_state === 'COLLECTED') step = 'Confirm receipt in Phlebotomy';
      else if (t.sample_state !== 'RECEIVED' || !t.is_collected) step = 'Check sample in Phlebotomy';
      else step = t.status === 'READY' ? 'Awaiting verification' : 'Complete result entry in Results';
      return [t.id, step];
    }));
    return {
      ready: false, draft: true, case: { caseId: c.case_id, balance: Number(c.balance) },
      readyMessage: !tests.length ? 'No tests booked.' :
        tests.every(t => steps.get(t.id) === 'Awaiting verification')
          ? 'Review the saved results in Verification before release.'
          : 'Complete the steps below before verification.',
      tests: outTests.map(t => ({ ...t, nextStep: steps.get(t.id) })),
    };
  }
  const [signatures] = await pool.query(
    'SELECT id, slot_number, doctor_name, qualifications, position_in_report, is_active, signature_image_path FROM signatures WHERE lab_id = ? AND is_active = 1 AND doctor_name IS NOT NULL ORDER BY slot_number',
    [lab.id || 0],
  );
  // Previous saved results for this case (the report's History toggle).
  const [history] = await pool.query(
    `SELECT h.id, h.result_value, h.flag, h.created_at, st.name AS parameter, o.name AS entered_by
     FROM case_result_history h
     LEFT JOIN sub_tests st ON st.id = h.sub_test_id
     LEFT JOIN operators o ON o.id = h.entered_by
     WHERE h.case_test_id IN (SELECT id FROM case_tests WHERE case_id = ?)
     ORDER BY h.created_at DESC, h.id DESC LIMIT 50`,
    [c.id],
  );
  const pathologist = c.signature_doctor
    ? { name: c.signature_doctor, qualifications: c.signature_qualifications, state: 'Verified' }
    : { name: null, qualifications: null, state: 'Report Verified' };
  return {
    lab: labPublic(lab),
    case: {
      id: c.id, caseId: c.case_id, createdAt: c.created_at, dueAt: c.due_at, status: c.status,
      specimen: c.specimen || 'Taken in Lab',
      total: Number(c.total), net: Number(c.net), paid: Number(c.paid),
      duePaid: Number(c.due_paid), balance: Number(c.balance),
    },
    patient: {
      mrn: c.mrn, patientNumber: c.patient_number, fullName: c.full_name, phone: c.phone,
      age: c.age, ageUnit: c.age_unit, gender: c.gender, cnic: c.cnic, address: c.address,
    },
    collectionPoint: c.collection_point, panel: c.panel, consultant: c.consultant,
    tests: outTests,
    signatures: signatures.map((s) => ({ id: s.id, doctorName: s.doctor_name, qualifications: s.qualifications, position: s.position_in_report, signatureImageUrl: s.signature_image_path ? `/uploads/${s.signature_image_path}` : null })),
    history: history.map((h) => ({ id: h.id, parameter: h.parameter || 'Result', value: h.result_value, flag: h.flag || '', enteredAt: h.created_at, enteredBy: h.entered_by })),
    pathologist,
    printedAt: new Date().toISOString(),
    printedBy: operatorName || 'Admin',
    reportUrl: reportUrl(c.case_id),
    qrDataUrl: await QRCode.toDataURL(reportUrl(c.case_id), { width: 180, margin: 1 }),
    ready: released(c) && anyResult,
    readyMessage: anyResult ? '' : 'No Test Ready to Print',
    allowPrintWithBalance: true,
    printBlockedReason: null,
    footer: 'Electronically verified report. No signatures required, For DIAGNOSTIC purpose only, Not valid for legal purposes.',
  };
}

// ---- desktop-agent probes --------------------------------------------------

// Probe a local agent's /status with a short timeout. Returns
// { installed, detail, connected, configured, reason, version } — the
// agent's own status body is passed through so the UI can tell
// "installed but not configured" (WhatsApp without Meta credentials)
// apart from "not installed". Never throws, never hangs.
async function probeAgent(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AGENT_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { installed: false, detail: `Agent answered with HTTP ${res.status}.` };
    let body = {};
    try { body = await res.json(); } catch { /* plain-text status */ }
    const detail = body.version ? `version ${body.version}` : (body.status || '');
    return {
      installed: true, detail,
      connected: body.connected !== undefined ? body.connected : true,
      configured: body.configured !== undefined ? body.configured : true,
      reason: body.reason || null,
      version: body.version || null,
    };
  } catch {
    return { installed: false };
  } finally {
    clearTimeout(timer);
  }
}

// Agent status for the preview modals (Print / WhatsApp buttons).
router.get('/agents/status', requireAnyPermission('Search', 'Result Entry', 'Reports', 'Reception'), async (req, res, next) => {
  try {
    const [whatsapp, printing] = await Promise.all([
      probeAgent('http://127.0.0.1:3001/status'),
      probeAgent('http://localhost:59160/status'),
    ]);
    res.json({ whatsapp, printing });
  } catch (err) { next(err); }
});

// ---- Pay Dues --------------------------------------------------------------

// POST /cases/:id/pay-dues — record a due payment (§3.2/§3.30 walkthrough).
// Body: { amount, paymentMode }. Overpayment is rejected; the payment is
// recorded in case_payments (is_due_payment = 1) and Paid / Due Paid /
// Balance are recomputed server-side. The toast text is the original's:
// "Cash updated successfully".
router.post('/cases/:id/pay-dues', requireAnyPermission('Search', 'Reception'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const amount = num(req.body?.amount);
    const mode = req.body?.paymentMode || 'Cash';
    if (amount === null || amount <= 0) return bad(res, 'Due Received amount must be greater than 0.');
    if (!PAYMENT_MODES.includes(mode)) return bad(res, `Payment mode must be one of: ${PAYMENT_MODES.join(', ')}.`);
    await conn.beginTransaction();
    const [[c]] = await conn.query(
      'SELECT id, case_id, status, total, net, paid, due_paid, balance FROM cases WHERE (id = ? OR case_id = ?) AND lab_id = ? FOR UPDATE',
      [req.params.id, req.params.id, req.user.lab_id],
    );
    if (!c) { await conn.rollback(); return res.status(404).json({ error: 'Not Found', message: 'Case not found.' }); }
    if (c.status === 'CANCELLED') { await conn.rollback(); return bad(res, 'A cancelled case cannot receive payments.'); }
    const balance = round2(Number(c.balance));
    if (round2(amount) > balance) {
      await conn.rollback();
      return bad(res, `Due Received (Rs ${round2(amount).toFixed(2)}) cannot be more than the outstanding Balance (Rs ${balance.toFixed(2)}).`);
    }
    const [payIns] = await conn.query(
      'INSERT INTO case_payments (case_id, payment_mode, amount, is_due_payment, received_by) VALUES (?,?,?,?,?)',
      [c.id, mode, round2(amount), 1, req.user.id],
    );
    await writeOutbox(conn, 'case_payments', payIns.insertId, 'INSERT', {
      case_id: c.id,
      payment_mode: mode,
      amount: round2(amount),
    });
    const duePaid = round2(Number(c.due_paid) + amount);
    const newBalance = round2(Number(c.net) - Number(c.paid) - duePaid);
    await conn.query('UPDATE cases SET due_paid = ?, balance = ? WHERE id = ?', [duePaid, newBalance, c.id]);
    await writeCaseOutbox(conn, c.id, 'UPDATE');
    await conn.commit();
    res.json({
      message: 'Cash updated successfully',
      caseId: c.case_id,
      total: Number(c.total), net: Number(c.net), paid: Number(c.paid),
      duePaid, balance: newBalance,
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally {
    conn.release();
  }
});

// ---- slip ------------------------------------------------------------------

// GET /cases/:id/slip — JSON data for the Slip Preview modal.
router.get('/cases/:id/slip', requirePermission('Search'), async (req, res, next) => {
  try {
    const lab = await loadLab(req.user.lab_id);
    const c = await loadCase(req.params.id, req.user.lab_id);
    if (!c) return res.status(404).json({ error: 'Not Found', message: 'Case not found.' });
    const tests = await loadCaseTests(c.id);
    res.json(await slipData(lab, c, tests, req.user.userid));
  } catch (err) { next(err); }
});

function canViewCaseReport(req, c) {
  if (req.user.kind === 'patient') {
    return c.patient_id === req.user.id;
  }
  const perms = req.user.permissions || [];
  return perms.includes('Result Entry') || perms.includes('Reports');
}

// GET /cases/:id/report — JSON data for the Report Preview modal.
// Accessible by staff (Result Entry / Reports) and by a logged-in Patient for their own cases.
router.get('/cases/:id/report', async (req, res, next) => {
  try {
    const c = req.user.kind === 'patient' ? await loadCasePublicByCaseId(req.params.id) : await loadCase(req.params.id, req.user.lab_id);
    if (!c || !canViewCaseReport(req,c)) return res.status(404).json({message:'Report unavailable.'});
    const staffDraft = req.user.kind === 'operator' && c.status === 'PENDING' && !Number(c.is_verified);
    if (!staffDraft && releaseBlock(c)) return res.status(409).json({message:releaseBlock(c)});
    const lab = await loadLab(c.lab_id);
    const tests = await loadCaseTests(c.id);
    res.json(await reportData(lab, c, tests, req.user.userid));
  } catch (err) { next(err); }
});

// ---- server-side PDFs ------------------------------------------------------

async function qrPng(text) {
  return QRCode.toBuffer(text, { type: 'png', width: 180, margin: 1 });
}

async function barcodePng(text) {
  return bwipjs.toBuffer({ bcid: 'code128', text: String(text), scale: 2, height: 10, includetext: true, textxalign: 'center' });
}

function newPdfDoc() {
  return new PDFDocument({ size: 'A4', margins: { top: 36, bottom: 36, left: 40, right: 40 } });
}

function pdfLabHeader(doc, lab) {
  // Lab logo (Lab Setting upload), drawn above the name when present.
  if (lab.logoUrl) {
    const logoPath = path.join(__dirname, '..', '..', 'uploads', lab.logoUrl.replace(/^\/uploads\//, ''));
    try { if (fs.existsSync(logoPath)) doc.image(logoPath, (doc.page.width - 90) / 2, doc.y, { width: 90, fit: [90, 60] }); } catch { /* logo is decorative; a bad file must not break the PDF */ }
  }
  doc.font('Helvetica-Bold').fontSize(16).text(lab.name || 'Tayyah Medical Store', { align: 'center' });
  if (lab.slogan) doc.font('Helvetica').fontSize(9).text(lab.slogan, { align: 'center' });
  if (lab.showContactInfo === false) { doc.moveDown(0.2); return; }
  const contact = [lab.address, lab.phone ? `Phone: ${lab.phone}` : '', lab.email || ''].filter(Boolean).join('  |  ');
  if (contact) doc.fontSize(8).fillColor('#555').text(contact, { align: 'center' });
  doc.fillColor('#000');
  doc.moveDown(0.3);
  doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
  doc.moveDown(0.5);
}

function pdfKeyValues(doc, pairs) {
  // Two-column key/value grid; pairs = [[label, value], ...].
  const left = doc.page.margins.left;
  const colW = (doc.page.width - doc.page.margins.left - doc.page.margins.right) / 2;
  const startY = doc.y;
  let y = startY;
  pairs.forEach(([label, value], i) => {
    const x = left + (i % 2) * colW;
    if (i % 2 === 0 && i > 0) y += 16;
    doc.font('Helvetica-Bold').fontSize(9).text(`${label}: `, x, y, { continued: true });
    doc.font('Helvetica').fontSize(9).text(String(value ?? '—'));
  });
  doc.y = y + 18;
}

function pdfTestsTable(doc, tests) {
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  doc.font('Helvetica-Bold').fontSize(10);
  doc.text('Test', left, doc.y, { width: width * 0.5, continued: true });
  doc.text('Charges', left + width * 0.5, doc.y, { width: width * 0.2, align: 'right', continued: true });
  doc.text('Discount', left + width * 0.7, doc.y, { width: width * 0.15, align: 'right', continued: true });
  doc.text('Net', left + width * 0.85, doc.y, { width: width * 0.15, align: 'right' });
  doc.moveDown(0.2);
  doc.moveTo(left, doc.y).lineTo(left + width, doc.y).stroke();
  doc.moveDown(0.3);
  doc.font('Helvetica').fontSize(9);
  for (const t of tests) {
    doc.text(t.name, left, doc.y, { width: width * 0.5, continued: true });
    doc.text(Number(t.charges).toFixed(2), left + width * 0.5, doc.y, { width: width * 0.2, align: 'right', continued: true });
    doc.text(Number(t.discount).toFixed(2), left + width * 0.7, doc.y, { width: width * 0.15, align: 'right', continued: true });
    doc.text(Number(t.net).toFixed(2), left + width * 0.85, doc.y, { width: width * 0.15, align: 'right' });
    doc.moveDown(0.25);
  }
}

function pdfBilling(doc, c) {
  const rows = [
    ['Total', c.total], ['Discount', c.discountAmount], ['Net Bill', c.net],
    ['Paid', c.paid], ['Due Paid', c.duePaid], ['Balance', c.balance],
  ];
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  doc.moveDown(0.4);
  for (const [label, value] of rows) {
    const bold = label === 'Balance' || label === 'Net Bill';
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
    doc.text(label, left + width * 0.55, doc.y, { width: width * 0.25, continued: true });
    doc.text(Number(value).toFixed(2), left + width * 0.8, doc.y, { width: width * 0.2, align: 'right' });
    doc.moveDown(0.2);
  }
}

// One slip copy (Lab Copy or Patient Copy). Same content both times — the
// original duplicated a "** LAB COPY **" line and printed credentials;
// this build prints one clean copy label and no credentials at all.
async function drawSlipCopy(doc, data, copyLabel, qr, barcode) {
  pdfLabHeader(doc, data.lab);
  doc.font('Helvetica-Bold').fontSize(12).text(copyLabel, { align: 'center' });
  doc.moveDown(0.4);
  pdfKeyValues(doc, [
    ['Patient', data.patient.fullName],
    ['Case ID', data.case.caseId],
    ['MRN', data.patient.mrn],
    ['Date', fmtDT(data.case.createdAt)],
    ['Age / Gender', `${data.patient.age} ${data.patient.ageUnit === 'Y' ? 'Y(s)' : data.patient.ageUnit} / ${data.patient.gender}`],
    ['Phone', data.patient.phone || '—'],
    ['Collection Point', data.collectionPoint || '—'],
    ['Panel', data.panel || '—'],
    ['Consultant', data.consultant || '—'],
    ['Due Date', data.case.dueAt ? fmtDT(data.case.dueAt) : '—'],
  ]);
  doc.moveDown(0.3);
  pdfTestsTable(doc, data.tests);
  pdfBilling(doc, data.case);
  doc.moveDown(0.6);
  // QR "Track Online" + case barcode, side by side.
  const y = doc.y;
  doc.image(qr, doc.page.margins.left, y, { width: 90 });
  doc.fontSize(8).text('Track Online — scan to view your report', doc.page.margins.left, y + 94, { width: 140 });
  doc.image(barcode, doc.page.width - doc.page.margins.right - 180, y + 20, { width: 180 });
  doc.fontSize(8).text(data.case.caseId, doc.page.width - doc.page.margins.right - 180, y + 70, { width: 180, align: 'center' });
  doc.y = y + 115;
}

async function buildSlipPdf(data) {
  const qr = await qrPng(data.reportUrl);
  const barcode = await barcodePng(data.case.caseId);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 36, bottom: 36, left: 40, right: 40 } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const template = data.lab && data.lab.defaultSlipTemplate === 2 ? 2 : 1;
    const first = template === 2
      ? drawSlipCopy(doc, data, 'PATIENT COPY', qr, barcode)
      : drawSlipCopy(doc, data, 'LAB COPY', qr, barcode)
          .then(() => { doc.addPage(); return drawSlipCopy(doc, data, 'PATIENT COPY', qr, barcode); });
    first.then(() => doc.end())
      .catch(reject);
  });
}

function rangeText(p) {
  if (p.refMin === null || p.refMin === undefined || p.refMax === null || p.refMax === undefined) return '—';
  return `${p.refMin} - ${p.refMax}${p.units ? ` ${p.units}` : ''}`;
}

function flagText(flag) {
  if (!flag) return '';
  if (flag === 'CRITICAL_LOW') return 'CRITICAL LOW';
  if (flag === 'CRITICAL_HIGH') return 'CRITICAL HIGH';
  return flag;
}

async function buildReportPdf(data, opts) {
  const qr = await qrPng(data.reportUrl);
  const barcode = await barcodePng(data.case.caseId);
  return new Promise((resolve, reject) => {
    const ls = data.lab || {};
    const inch = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback) * 72;
    const doc = new PDFDocument({
      size: 'A4',
      margins: {
        top: inch(ls.marginTop, 0.5), bottom: inch(ls.marginBottom, 0.5),
        left: inch(ls.marginLeft, 0.5), right: inch(ls.marginRight, 0.5),
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      if (opts.showHeader) pdfLabHeader(doc, data.lab);
      const p = data.patient;
      doc.font('Helvetica-Bold').fontSize(11).text('PATIENT REPORT', { align: 'center' });
      doc.moveDown(0.4);
      pdfKeyValues(doc, [
        ['Patient', p.fullName],
        ['Case ID', data.case.caseId],
        ['MRN', p.mrn],
        ['Age / Gender', `${p.age} ${p.ageUnit === 'Y' ? 'Y(s)' : p.ageUnit} / ${p.gender}`],
        ['Collection Point', data.collectionPoint || '—'],
        ['Panel', data.panel || '—'],
        ['Consultant', data.consultant || '—'],
        ['Date', fmtDT(data.case.createdAt)],
      ]);
      doc.moveDown(0.3);
      const left = doc.page.margins.left;
      const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      for (const t of data.tests) {
        doc.font('Helvetica-Bold').fontSize(12).text(t.name.toUpperCase());
        if (t.department) doc.font('Helvetica').fontSize(8).fillColor('#555').text(t.department);
        doc.fillColor('#000');
        doc.moveDown(0.2);
        doc.font('Helvetica-Bold').fontSize(9);
        doc.text('Parameter', left, doc.y, { width: width * 0.34, continued: true });
        doc.text('Result', left + width * 0.34, doc.y, { width: width * 0.16, continued: true });
        doc.text('Units', left + width * 0.5, doc.y, { width: width * 0.14, continued: true });
        doc.text('Reference Range', left + width * 0.64, doc.y, { width: width * 0.24, continued: true });
        doc.text('Flag', left + width * 0.88, doc.y, { width: width * 0.12 });
        doc.moveDown(0.15);
        doc.moveTo(left, doc.y).lineTo(left + width, doc.y).stroke();
        doc.moveDown(0.25);
        doc.font('Helvetica').fontSize(9);
        for (const par of t.parameters) {
          const flag = flagText(par.flag);
          if (flag) doc.fillColor('#b91c1c'); else doc.fillColor('#000');
          doc.text(par.name, left, doc.y, { width: width * 0.34, continued: true });
          doc.text(par.value ?? '—', left + width * 0.34, doc.y, { width: width * 0.16, continued: true });
          doc.text(par.units || '—', left + width * 0.5, doc.y, { width: width * 0.14, continued: true });
          doc.text(rangeText(par), left + width * 0.64, doc.y, { width: width * 0.24, continued: true });
          doc.text(flag, left + width * 0.88, doc.y, { width: width * 0.12 });
          doc.fillColor('#000');
          doc.moveDown(0.15);
        }
        doc.moveDown(0.5);
      }
      // Result history (previous saves), shown when the History toggle is on.
      if (opts.showHistory && data.history && data.history.length > 0) {
        doc.moveDown(0.6);
        doc.font('Helvetica-Bold').fontSize(10).text('History (previous results)');
        doc.moveDown(0.2);
        doc.font('Helvetica').fontSize(8);
        for (const h of data.history.slice(0, 20)) {
          doc.text(`${fmtDT(h.enteredAt)} — ${h.parameter}: ${h.value}${h.flag ? ` (${flagText(h.flag)})` : ''}${h.enteredBy ? ` — ${h.enteredBy}` : ''}`);
          doc.moveDown(0.1);
        }
      }
      // Signatures of the active doctors (hidden when the Report tab's
      // Show Signature toggle is off). A stored signature image is drawn
      // above the doctor's name, in the position from Signature settings.
      if (opts.showSignature !== false && data.signatures.length > 0) {
        doc.moveDown(0.4);
        doc.font('Helvetica-Bold').fontSize(10).text('Signatures');
        doc.moveDown(0.3);
        const sigY = doc.y;
        const ordered = [...data.signatures].sort((a, b) => {
          const rank = { Left: 0, Center: 1, Right: 2 };
          return (rank[a.position] ?? 1) - (rank[b.position] ?? 1);
        });
        const sigW = width / Math.max(1, ordered.length || 1);
        ordered.forEach((sg, i) => {
          const x = left + i * sigW;
          let imgH = 0;
          if (sg.signatureImageUrl) {
            const imgPath = path.join(__dirname, '..', '..', 'uploads', sg.signatureImageUrl.replace(/^\/uploads\//, ''));
            try {
              if (fs.existsSync(imgPath)) { doc.image(imgPath, x, sigY, { width: 90, height: 36, fit: [90, 36] }); imgH = 38; }
            } catch { /* image is decorative; never break the PDF */ }
          }
          doc.font('Helvetica-Bold').fontSize(9).text(sg.doctorName, x, sigY + imgH, { width: sigW - 10 });
          if (sg.qualifications) doc.font('Helvetica').fontSize(8).fillColor('#555').text(sg.qualifications, x, sigY + imgH + 13, { width: sigW - 10 });
          doc.fillColor('#000');
        });
        doc.y = sigY + 78;
      }
      if (data.pathologist.name) {
        doc.font('Helvetica-Bold').fontSize(10).text(`Pathologist: ${data.pathologist.name} — ${data.pathologist.state}`);
      } else {
        doc.font('Helvetica-Bold').fontSize(10).text(`Pathologist: ${data.pathologist.state}`);
      }
      if (opts.showStamps) {
        doc.moveDown(0.5);
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#15803d').text('[ Report Verified ]');
        doc.fillColor('#000');
      }
      doc.moveDown(0.8);
      if (opts.showFooter) {
        doc.font('Helvetica-Oblique').fontSize(8).fillColor('#555').text(data.footer, { align: 'center' });
        doc.fillColor('#000');
      }
      doc.moveDown(0.4);
      doc.font('Helvetica').fontSize(8).text(`Printed by: ${data.printedBy} at ${fmtDT(data.printedAt)}`, { align: 'left' });
      doc.font('Helvetica').fontSize(8).text('1/1', { align: 'right' });
      doc.moveDown(0.4);
      doc.image(qr, left, doc.y, { width: 70 });
      doc.image(barcode, doc.page.width - doc.page.margins.right - 160, doc.y, { width: 160 });
      doc.end();
    } catch (err) { reject(err); }
  });
}

// GET /cases/:id/slip.pdf — server-side slip PDF (works with no agent).
router.get('/cases/:id/slip.pdf', requirePermission('Search'), async (req, res, next) => {
  try {
    const lab = await loadLab(req.user.lab_id);
    const c = await loadCase(req.params.id, req.user.lab_id);
    if (!c) return res.status(404).json({ error: 'Not Found', message: 'Case not found.' });
    const tests = await loadCaseTests(c.id);
    const pdf = await buildSlipPdf(await slipData(lab, c, tests));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="slip-${c.case_id}.pdf"`);
    res.setHeader('Content-Length', pdf.length);
    res.send(pdf);
  } catch (err) { next(err); }
});

// GET /cases/:id/report.pdf — server-side report PDF (works with no agent).
// Query: showHeader=1, showFooter=1, showStamps=0/1, showHistory=1.
router.get('/cases/:id/report.pdf', async (req, res, next) => {
  try {
    const c = req.user.kind === 'patient' ? await loadCasePublicByCaseId(req.params.id) : await loadCase(req.params.id, req.user.lab_id);
    if (!c || !canViewCaseReport(req,c)) return res.status(404).json({message:'Report unavailable.'});
    const lab = await loadLab(c.lab_id);
    if (releaseBlock(c)) return res.status(409).json({message:releaseBlock(c)});
    const tests = await loadCaseTests(c.id);
    const data = await reportData(lab, c, tests, req.user.userid);
    if (!data.ready) return res.status(400).json({ error: 'Bad Request', message: 'No Test Ready to Print' });
    await sendReportPdf(res, data, c, req.query);
  } catch (err) { next(err); }
});

// ---- print / whatsapp (agent-backed, graceful degradation) ------------------

// POST /cases/:id/print { kind: 'slip' | 'report' } — Print button.
// No agent -> a clear "Printing Agent is not installed" message, never
// silence. Agent answering -> the server-generated slip/report PDF is
// sent to the agent's pinned POST /print contract (Phase 4) and the
// agent's real result is reported.
// Lab Setting flags respected: thermalSlip -> format 'thermal' (80 mm
// receipt) else 'a4'; the case's printLabCopy flag is passed as labCopy
// (the slip PDF already contains the Lab Copy page when the lab's slip
// template is 1) and recorded on the print job.
router.post('/cases/:id/print', requireAnyPermission('Search', 'Result Entry', 'Reports'), async (req, res, next) => {
  try {
    const kind = req.body?.kind === 'report' ? 'report' : 'slip';
    const lab = await loadLab(req.user.lab_id);
    const c = await loadCase(req.params.id, req.user.lab_id);
    if (!c) return res.status(404).json({ error: 'Not Found', message: 'Case not found.' });
    if (kind === 'report' && releaseBlock(c)) return res.status(409).json({message:releaseBlock(c)});
    const tests = await loadCaseTests(c.id);
    let pdf;
    if (kind === 'report') {
      const data = await reportData(lab, c, tests, req.user.userid);
      if (!data.ready) return res.status(400).json({ error: 'Bad Request', message: 'No Test Ready to Print' });
      pdf = await buildReportPdf(data, {
        showHeader: data.lab.showHeader, showFooter: data.lab.showFooter,
        showSignature: data.lab.showSignature, showStamps: false, showHistory: true,
      });
    } else {
      pdf = await buildSlipPdf(await slipData(lab, c, tests));
    }
    const agent = await probeAgent('http://localhost:59160/status');
    if (!agent.installed) {
      return res.status(503).json({ error: 'Service Unavailable', message: 'Printing Agent is not installed', agentInstalled: false });
    }
    // The agent is up: send the print job (pinned Phase 4 contract) and
    // report its real result. The PDF upload gets a longer timeout than
    // the 2s status probe.
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const r = await fetch('http://localhost:59160/print', {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: kind, pdfBase64: pdf.toString('base64'),
          format: lab.thermal_slip === 1 ? 'thermal' : 'a4',
          copies: 1, caseId: c.case_id, labCopy: c.print_lab_copy === 1,
        }),
      }).finally(() => clearTimeout(timer));
      const out = await r.json().catch(() => ({}));
      if (!r.ok || out.success === false) {
        return res.status(502).json({ error: 'Bad Gateway', message: out.error || `Printing Agent answered but did not accept the print job (HTTP ${r.status}).`, agentInstalled: true });
      }
      if (out.status !== 'saved-to-file') {
        await pool.query('UPDATE cases SET is_printed = 1 WHERE id = ?', [c.id]);
        try { await writeCaseOutbox(pool, c.id, 'UPDATE'); } catch { /* ignore outbox error after print */ }
      }
      const where = out.status === 'saved-to-file'
        ? 'No printer is installed on this computer, so the job was saved as a PDF file.'
        : `Printed on ${out.printer || 'the default printer'}.`;
      return res.json({ message: `Print job sent to the Printing Agent (${out.status}). ${where}`, agentInstalled: true, jobId: out.jobId || null, jobStatus: out.status || null, outputPath: out.outputPath || null });
    } catch {
      return res.status(502).json({ error: 'Bad Gateway', message: 'Printing Agent could not be reached to send the print job.', agentInstalled: true });
    }
  } catch (err) { next(err); }
});

// POST /cases/:id/whatsapp { kind: 'slip'|'report', action: 'pdf'|'link' }
// — WhatsApp button. No agent -> the original's exact message and the
// Send buttons stay disabled in the UI. Agent answering -> the agent's
// /send is called and its real result is reported (never a fake success).
router.post('/cases/:id/whatsapp', requireAnyPermission('Search', 'Result Entry', 'Reports'), async (req, res, next) => {
  try {
    const kind = req.body?.kind === 'report' ? 'report' : 'slip';
    if (req.body?.action === 'pdf') return bad(res,'Use the report link or download the released PDF.');
    const lab = await loadLab(req.user.lab_id);
    const c = await loadCase(req.params.id, req.user.lab_id);
    if (!c) return res.status(404).json({ error: 'Not Found', message: 'Case not found.' });
    if (kind === 'report' && releaseBlock(c)) return res.status(409).json({message:releaseBlock(c)});
    const agent = await probeAgent('http://127.0.0.1:3001/status');
    if (!agent.installed) {
      return res.status(503).json({ error: 'Service Unavailable', message: 'Agent not installed, Please install agent to send via WhatsApp', agentInstalled: false });
    }
    const phone = (c.whatsapp_no || c.phone || '').replace(/\D/g, '');
    if (!phone) return bad(res, 'This patient has no phone number to send WhatsApp to.');
    const link = reportUrl(c.case_id);
    const message = kind === 'report'
      ? `Dear ${c.full_name} Your report is ready. View it here: ${link}`
      : `Dear ${c.full_name} (${c.age} ${c.age_unit === 'Y' ? 'Y(s)' : c.age_unit}) Thank you for visiting us. Total Bill: ${Number(c.total).toFixed(2)} Discount: ${Number(c.discount_amount).toFixed(2)} Net Bill: ${Number(c.net).toFixed(2)} Paid: ${Number(c.paid).toFixed(2)} Balance: ${Number(c.balance).toFixed(2)}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const body = { phone, message };
      const r = await fetch('http://127.0.0.1:3001/send', {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).finally(() => clearTimeout(timer));
      const out = await r.json().catch(() => ({}));
      if (!r.ok || out.success === false) {
        return res.status(502).json({ error: 'Bad Gateway', message: out.error || out.message || `WhatsApp agent rejected the message (HTTP ${r.status}).`, agentInstalled: true });
      }
      return res.json({ message: 'Message sent via WhatsApp.', agentInstalled: true, messageId: out.messageId || null, sentPdf: Boolean(body.mediaPath) });
    } catch {
      return res.status(502).json({ error: 'Bad Gateway', message: 'WhatsApp agent could not be reached to send the message.', agentInstalled: true });
    }
  } catch (err) { next(err); }
});

// ---- /reports --------------------------------------------------------------

// GET /reports (§3.28) — filters: date range, Collection Point,
// Consultants, Panel, MR#, Case ID, Patient Name, Phone, Dues Only.
//
// INCLUSION RULE (documented — the original's rule was not determinable:
// AA was excluded while Test Patient Two was listed): a case is listed
// when it is not cancelled AND it has at least one saved result OR any
// payment recorded (Paid > 0 or Due Paid > 0). A case with no results and
// no payment at all (the demo's AA: CREATININE, Total 400, Paid 0, Dues
// 400) is therefore excluded; a PENDING case with a partial payment
// (Test Patient Two: Paid 400) is listed. Dues Only narrows to Balance > 0.
router.get('/reports', requirePermission('Reports'), async (req, res, next) => {
  try {
    const where = ['c.lab_id = ?', "c.status <> 'CANCELLED'", '(c.paid > 0 OR c.due_paid > 0 OR EXISTS (SELECT 1 FROM case_results r JOIN case_tests ct2 ON ct2.id = r.case_test_id WHERE ct2.case_id = c.id) OR EXISTS (SELECT 1 FROM case_tests ct3 WHERE ct3.case_id = c.id AND ct3.result_value IS NOT NULL AND ct3.result_value <> \'\'))'];
    const params = [req.user.lab_id];
    if (req.query.dateFrom) { where.push('DATE(c.created_at) >= ?'); params.push(req.query.dateFrom); }
    if (req.query.dateTo) { where.push('DATE(c.created_at) <= ?'); params.push(req.query.dateTo); }
    if (req.query.collectionPointId) { where.push('c.collection_point_id = ?'); params.push(Number(req.query.collectionPointId)); }
    if (req.query.panelId) { where.push('c.panel_id = ?'); params.push(Number(req.query.panelId)); }
    if (req.query.consultantId) { where.push('c.consultant_id = ?'); params.push(Number(req.query.consultantId)); }
    if (req.query.mrn) { where.push('p.mrn LIKE ?'); params.push(`%${req.query.mrn}%`); }
    if (req.query.caseId) { where.push('c.case_id LIKE ?'); params.push(`%${req.query.caseId}%`); }
    if (req.query.name) { where.push('p.full_name LIKE ?'); params.push(`%${req.query.name}%`); }
    if (req.query.phone) { where.push('(p.phone LIKE ? OR p.whatsapp_no LIKE ?)'); params.push(`%${req.query.phone}%`, `%${req.query.phone}%`); }
    if (req.query.duesOnly === '1' || req.query.duesOnly === 'true') where.push('c.balance > 0');
    const [rows] = await pool.query(
      `SELECT c.id, c.case_id, c.created_at, c.due_at, c.status, c.total, c.discount_percent,
              c.discount_amount, c.net, c.paid, c.due_paid, c.balance, c.is_printed, c.is_verified,
              p.id AS patient_id, p.mrn, p.patient_number, p.full_name, p.phone, p.whatsapp_no,
              p.age, p.age_unit, p.gender,
              cp.name AS collection_point, pn.name AS panel, co.name AS consultant
       FROM cases c
       JOIN patients p ON p.id = c.patient_id
       LEFT JOIN collection_points cp ON cp.id = c.collection_point_id
       LEFT JOIN panels pn ON pn.id = c.panel_id
       LEFT JOIN consultants co ON co.id = c.consultant_id
       WHERE ${where.join(' AND ')}
       ORDER BY c.created_at DESC, c.id DESC`,
      params,
    );
    if (rows.length === 0) return res.json({ total: 0, cases: [] });
    const ids = rows.map((r) => r.id);
    const [tests] = await pool.query(
      `SELECT ct.id, ct.case_id, ct.test_id, t.name AS test_name, t.pattern, ct.charges,
              ct.discount, ct.net, ct.is_urgent, ct.is_collected, ct.status,
              ct.result_value, ct.flag,
              EXISTS (SELECT 1 FROM case_results r WHERE r.case_test_id = ct.id) AS has_results
       FROM case_tests ct JOIN tests t ON t.id = ct.test_id
       WHERE ct.case_id IN (${ids.map(() => '?').join(',')}) ORDER BY ct.id`,
      ids,
    );
    const byCase = new Map();
    for (const t of tests) {
      if (!byCase.has(t.case_id)) byCase.set(t.case_id, []);
      byCase.get(t.case_id).push({ ...t, hasResults: t.has_results === 1 || (t.result_value !== null && t.result_value !== '') });
    }
    res.json({ total: rows.length, cases: rows.map((r) => ({ ...r, tests: byCase.get(r.id) || [] })) });
  } catch (err) { next(err); }
});

// ---- Summary export --------------------------------------------------------

// POST /summary/generate (§3.3) — body: { reportType: 'General Data',
// dateFrom, dateTo, groupBy: 'Date' }. Produces a 1-page server-side PDF
// listing the cases in the period with columns Patient/Test, Total,
// Discount, Net, Paid, Due; Sub Total / Total rows; Cash Received;
// Online Payment; "Generated on <date time>" footer. Download works
// with no agent running.
router.post('/summary/generate', requirePermission('Search'), async (req, res, next) => {
  try {
    const reportType = req.body?.reportType || 'General Data';
    if (reportType !== 'General Data') return bad(res, `Report Type "${reportType}" is not supported. Only "General Data" is available.`);
    const { dateFrom, dateTo } = req.body || {};
    if (!dateFrom || !dateTo) return bad(res, 'Period From and To dates are required.');
    const from = new Date(`${dateFrom}T00:00:00`);
    const to = new Date(`${dateTo}T23:59:59`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      return bad(res, 'Period dates are not valid (From must be on or before To).');
    }
    const groupBy = req.body?.groupBy || 'Date';
    if (groupBy !== 'Date') return bad(res, 'Group By must be "Date".');
    const lab = await loadLab(req.user.lab_id);
    const [rows] = await pool.query(
      `SELECT c.case_id, c.created_at, c.total, c.discount_amount, c.net, c.paid, c.due_paid, c.balance,
              p.full_name, GROUP_CONCAT(t.name SEPARATOR ', ') AS tests
       FROM cases c
       JOIN patients p ON p.id = c.patient_id
       LEFT JOIN case_tests ct ON ct.case_id = c.id
       LEFT JOIN tests t ON t.id = ct.test_id
       WHERE c.lab_id = ? AND c.status <> 'CANCELLED' AND DATE(c.created_at) >= ? AND DATE(c.created_at) <= ?
       GROUP BY c.id ORDER BY c.created_at, c.id`,
      [req.user.lab_id, dateFrom, dateTo],
    );
    const [payments] = await pool.query(
      `SELECT cp.payment_mode, SUM(cp.amount) AS total
       FROM case_payments cp JOIN cases c ON c.id = cp.case_id
       WHERE c.lab_id = ? AND c.status <> 'CANCELLED' AND DATE(cp.created_at) >= ? AND DATE(cp.created_at) <= ?
       GROUP BY cp.payment_mode`,
      [req.user.lab_id, dateFrom, dateTo],
    );
    const cashReceived = round2(Number((payments.find((p) => p.payment_mode === 'Cash') || {}).total || 0));
    const onlinePayment = round2(
      payments
        .filter((p) => p.payment_mode !== 'Cash')
        .reduce((acc, p) => acc + Number(p.total || 0), 0),
    );
    const totals = rows.reduce((a, r) => ({
      total: round2(a.total + Number(r.total)),
      discount: round2(a.discount + Number(r.discount_amount)),
      net: round2(a.net + Number(r.net)),
      paid: round2(a.paid + Number(r.paid) + Number(r.due_paid)),
      due: round2(a.due + Number(r.balance)),
    }), { total: 0, discount: 0, net: 0, paid: 0, due: 0 });

    const doc = new PDFDocument({ size: 'A4', margins: { top: 36, bottom: 36, left: 40, right: 40 } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => {
      const pdf = Buffer.concat(chunks);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="summary-${dateFrom}-to-${dateTo}.pdf"`);
      res.setHeader('Content-Length', pdf.length);
      res.send(pdf);
    });
    doc.on('error', next);
    pdfLabHeader(doc, lab);
    doc.font('Helvetica-Bold').fontSize(13).text('Summary Report — General Data', { align: 'center' });
    doc.font('Helvetica').fontSize(10).text(`Period: ${dateFrom} to ${dateTo}    Group By: Date`, { align: 'center' });
    doc.moveDown(0.6);
    const left = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const cols = [
      { label: 'Patient / Test', x: 0, w: 0.34 },
      { label: 'Total', x: 0.34, w: 0.13, align: 'right' },
      { label: 'Discount', x: 0.47, w: 0.13, align: 'right' },
      { label: 'Net', x: 0.60, w: 0.13, align: 'right' },
      { label: 'Paid', x: 0.73, w: 0.13, align: 'right' },
      { label: 'Due', x: 0.86, w: 0.14, align: 'right' },
    ];
    doc.font('Helvetica-Bold').fontSize(9);
    for (const col of cols) doc.text(col.label, left + width * col.x, doc.y, { width: width * col.w, align: col.align || 'left' });
    doc.moveDown(0.2);
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).stroke();
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(9);
    for (const r of rows) {
      const label = `${r.full_name} (${r.case_id})${r.tests ? ` — ${r.tests}` : ''}`;
      const vals = [label, Number(r.total).toFixed(2), Number(r.discount_amount).toFixed(2), Number(r.net).toFixed(2), (Number(r.paid) + Number(r.due_paid)).toFixed(2), Number(r.balance).toFixed(2)];
      const rowH = Math.max(16, doc.heightOfString(label, { width: width * cols[0].w }) + 4);
      if (doc.y + rowH > doc.page.height - doc.page.margins.bottom - 50) {
        doc.addPage();
      }
      const y0 = doc.y;
      for (let i = 0; i < cols.length; i += 1) {
        doc.text(vals[i], left + width * cols[i].x, y0, { width: width * cols[i].w, align: cols[i].align || 'left' });
      }
      doc.y = y0 + rowH;
    }
    doc.moveDown(0.3);
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).stroke();
    doc.moveDown(0.3);
    for (const label of ['Sub Total', 'Total']) {
      const vals = [label, totals.total.toFixed(2), totals.discount.toFixed(2), totals.net.toFixed(2), totals.paid.toFixed(2), totals.due.toFixed(2)];
      const y0 = doc.y;
      doc.font('Helvetica-Bold').fontSize(9);
      for (let i = 0; i < cols.length; i += 1) {
        doc.text(vals[i], left + width * cols[i].x, y0, { width: width * cols[i].w, align: cols[i].align || 'left' });
      }
      doc.y = y0 + 16;
    }
    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(10);
    doc.text(`Cash Received: ${cashReceived.toFixed(2)}`);
    doc.text(`Online Payment: ${onlinePayment.toFixed(2)}`);
    doc.moveDown(0.8);
    doc.fontSize(9).fillColor('#555').text(`Generated on ${fmtDT(new Date())}`);
    doc.fillColor('#000');
    doc.end();
  } catch (err) { next(err); }
});

module.exports = router;
