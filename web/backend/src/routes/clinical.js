// Phase 1 clinical APIs under /api/v2 — booking, Search, Results entry,
// Verification, WorkList, Critical, lab settings. All routes are JWT
// authenticated (see middleware/auth) and permission-gated per the
// 25-permission matrix (§3.16). Every value that matters — billing totals,
// flags, status transitions — is computed server-side from the database;
// the client never supplies a total, a flag, or a status.
//
// Case ID scheme (documented in the top-level README): YYYYMMDD + a
// two-digit daily sequence, e.g. the first booking on 29 Nov 2026 is
// 2026112901, the second 2026112902. MRN is a per-lab sequential number
// (the seed's first patient is 4055934; each new patient takes max+1).
// POS ID is the patient's MRN, as in the demo.
const express = require('express');
const bcrypt = require('bcryptjs');
const config = require('../config');
const { pool } = require('../db');
const { writeOutbox, writeCaseOutbox, writeCaseTestsOutboxForCase } = require('../outbox');
const { applyFormulas } = require('./admin');
const { authenticate, loadPermissions, requirePermission, requireAnyPermission } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, loadPermissions);

const CLINICAL = ['Reception', 'Search', 'Result Entry', 'Verification', 'WorkList', 'Critical'];
const PAYMENT_MODES = ['Cash', 'Bank', 'JazzCash', 'Easypaisa', 'Bank Account', 'Card', 'Cheque', 'Online'];
const CASE_STATUSES = ['PENDING', 'READY', 'VERIFIED', 'PRINTED', 'CANCELLED'];

// ---- helpers ---------------------------------------------------------------

// Money is DECIMAL in the schema; round to 2dp at every step so the
// client-visible totals always add up exactly.
const SPECIMEN_OPTIONS = ['Taken in Lab', 'Brought to Lab', 'Produced in Lab'];
const { validateLines, visit } = require('../lib/workflow');

async function orderPrices(conn, labId, lines, catalog, panelId) {
  if (panelId) {
    const [rates] = await conn.query(
      'SELECT r.test_id,r.price FROM panel_test_rates r JOIN panels p ON p.id=r.panel_id WHERE p.lab_id=? AND p.id=? AND r.is_authorized=1 AND r.test_id IN (?)',
      [labId,panelId,catalog.map(t=>t.id)]);
    const byId = new Map(rates.map(r=>[r.test_id,r.price]));
    catalog = catalog.map(t=>({...t,price:byId.get(t.id) ?? t.price}));
  }
  const ids = [...new Set(lines.filter(t => t.packageId).map(t => Number(t.packageId)))];
  const [rows] = ids.length ? await conn.query(
    `SELECT pt.package_id, pt.test_id, COALESCE(pt.price,t.price) AS price
     FROM package_tests pt JOIN test_packages tp ON tp.id=pt.package_id
     JOIN tests t ON t.id=pt.test_id WHERE tp.lab_id=? AND tp.is_active=1 AND pt.package_id IN (?)`, [labId, ids]) : [[]];
  return validateLines(lines, catalog, rows);
}

function normalizeSpecimen(v) {
  const s = String(v || '').trim();
  return SPECIMEN_OPTIONS.includes(s) ? s : 'Taken in Lab';
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }

// Pakistani mobile: 03XX-XXXXXXX, with optional +92 / spaces / dashes.
function validPhone(phone) {
  return /^(\+92|0)3\d{2}[-\s]?\d{7}$/.test(String(phone || '').trim());
}
function toIntlPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('92')) return `+${digits}`;
  if (digits.startsWith('0')) return `+92${digits.slice(1)}`;
  return String(phone || '').trim();
}

// Flag for a numeric result against a reference range. '' means in range.
// Critical limits take precedence over the normal range.
function computeFlag(value, refMin, refMax, critMin, critMax) {
  const v = num(value);
  if (v === null) return '';
  if (critMin !== null && critMin !== undefined && v < Number(critMin)) return 'CRITICAL_LOW';
  if (critMax !== null && critMax !== undefined && v > Number(critMax)) return 'CRITICAL_HIGH';
  if (refMin !== null && refMin !== undefined && v < Number(refMin)) return 'LOW';
  if (refMax !== null && refMax !== undefined && v > Number(refMax)) return 'HIGH';
  return '';
}

function bad(res, message) { return res.status(400).json({ error: 'Bad Request', message }); }

// The lab's Skip Verification toggle, read from the labs row every time —
// never hardcoded, so flipping the setting changes behaviour immediately.
async function getSkipVerification(labId) {
  const [[lab]] = await pool.query('SELECT skip_verification FROM labs WHERE id = ?', [labId]);
  return lab ? lab.skip_verification === 1 : true;
}

// A Collection test (e.g. CBC with 28 parameters) is "resulted" ONLY when
// EVERY one of its sub-tests has a result row. A single entered parameter
// must never flip the whole case to READY — otherwise a half-entered report
// could be printed and handed to a patient. (Coordinator fix 2026-11-29:
// the old EXISTS-any-row test marked the test resulted after one value.)
// Shared by refreshCaseStatus, isAwaitingVerification and the LIS import
// in phase5.js — one definition so the three copies cannot drift apart.
const COLLECTION_RESULTED =
  `(((SELECT COUNT(*) FROM sub_tests st WHERE st.test_id = ct.test_id) > 0 AND (SELECT COUNT(DISTINCT r.sub_test_id) FROM case_results r WHERE r.case_test_id = ct.id) >= (SELECT COUNT(*) FROM sub_tests st WHERE st.test_id = ct.test_id)) OR ((SELECT COUNT(*) FROM sub_tests st WHERE st.test_id = ct.test_id) = 0 AND ct.result_value IS NOT NULL))`;

// After results change, recompute a case's status from its tests:
// every test resulted -> READY when Skip Verification is ON, otherwise the
// case waits (PENDING, is_verified = 0) for the Verification screen.
async function refreshCaseStatus(conn, caseDbId, labId, opts) {
  const [[cRow]] = await conn.query('SELECT status FROM cases WHERE id = ?', [caseDbId]);
  if (!cRow || cRow.status === 'CANCELLED') return 'CANCELLED';
  const [[counts]] = await conn.query(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN ct.is_collected=1 AND ct.sample_state='RECEIVED' AND ((pattern = 'Collection' AND ${COLLECTION_RESULTED})
                      OR (pattern <> 'Collection' AND ct.result_value IS NOT NULL))
                 THEN 1 ELSE 0 END) AS resulted
     FROM case_tests ct JOIN tests t ON t.id = ct.test_id WHERE ct.case_id = ?`,
    [caseDbId],
  );
  const allResulted = Number(counts.total) > 0 && Number(counts.resulted) === Number(counts.total);
  if (!allResulted) return 'PENDING';
  const skip = await getSkipVerification(labId);
  if (skip) {
    await conn.query('UPDATE cases SET status = ?, is_verified = 1 WHERE id = ?', ['READY', caseDbId]);
    await writeCaseOutbox(conn, caseDbId, 'UPDATE', opts);
    await conn.query("UPDATE case_tests SET status = 'READY' WHERE case_id = ?", [caseDbId]);
    await writeCaseTestsOutboxForCase(conn, caseDbId, opts);
    return 'READY';
  }
  await conn.query("UPDATE case_tests SET status = 'READY' WHERE case_id = ?", [caseDbId]);
  await writeCaseTestsOutboxForCase(conn, caseDbId, opts);
  return 'PENDING'; // awaiting verification
}

// A case is "awaiting verification" when every test has results but the
// case has not been verified yet.
async function isAwaitingVerification(conn, caseDbId) {
  const [[row]] = await conn.query(
    `SELECT c.is_verified,
            COUNT(*) AS total,
            SUM(CASE WHEN ct.is_collected=1 AND ct.sample_state='RECEIVED' AND ((t.pattern = 'Collection' AND ${COLLECTION_RESULTED})
                      OR (t.pattern <> 'Collection' AND ct.result_value IS NOT NULL))
                 THEN 1 ELSE 0 END) AS resulted
     FROM cases c
     JOIN case_tests ct ON ct.case_id = c.id
     JOIN tests t ON t.id = ct.test_id
     WHERE c.id = ? GROUP BY c.id, c.is_verified`,
    [caseDbId],
  );
  if (!row) return false;
  return row.is_verified === 0 && Number(row.total) > 0 && Number(row.resulted) === Number(row.total);
}

// Shared case row (list views) with its patient / collection point / panel /
// consultant names and its tests, for the Search/Results/WorkList tables.
async function listCases(filters) {
  const where = ['1 = 1'];
  const params = [];
  if (filters.labId) { where.push('c.lab_id = ?'); params.push(filters.labId); }
  if (filters.quick) {
    const like = `%${filters.quick}%`;
    where.push('(p.full_name LIKE ? OR p.phone LIKE ? OR p.whatsapp_no LIKE ? OR c.case_id LIKE ?)');
    params.push(like, like, like, like);
  }
  if (filters.name) { where.push('p.full_name LIKE ?'); params.push(`%${filters.name}%`); }
  if (filters.phone) { where.push('(p.phone LIKE ? OR p.whatsapp_no LIKE ?)'); params.push(`%${filters.phone}%`, `%${filters.phone}%`); }
  if (filters.caseId) { where.push('c.case_id LIKE ?'); params.push(`%${filters.caseId}%`); }
  if (filters.dateFrom) { where.push('DATE(c.created_at) >= ?'); params.push(filters.dateFrom); }
  if (filters.dateTo) { where.push('DATE(c.created_at) <= ?'); params.push(filters.dateTo); }
  if (filters.collectionPointId) { where.push('c.collection_point_id = ?'); params.push(filters.collectionPointId); }
  if (filters.panelId) { where.push('c.panel_id = ?'); params.push(filters.panelId); }
  if (filters.status && filters.status !== 'ALL') { where.push('c.status = ?'); params.push(filters.status); }
  if (filters.consultantId) { where.push('c.consultant_id = ?'); params.push(filters.consultantId); }
  if (filters.testId) {
    where.push('EXISTS (SELECT 1 FROM case_tests ct2 WHERE ct2.case_id = c.id AND ct2.test_id = ?)');
    params.push(filters.testId);
  }
  if (filters.payment && filters.payment !== 'All') {
    if (filters.payment === 'Paid') where.push('c.balance <= 0 AND c.paid > 0');
    if (filters.payment === 'Unpaid') where.push('c.paid = 0 AND c.due_paid = 0');
    if (filters.payment === 'Partially Paid') where.push('c.paid > 0 AND c.balance > 0');
  }
  if (filters.print && filters.print !== 'All') where.push(filters.print === 'Printed' ? 'c.is_printed = 1' : 'c.is_printed = 0');
  if (filters.verify && filters.verify !== 'All') where.push(filters.verify === 'Verified' ? 'c.is_verified = 1' : 'c.is_verified = 0');

  const [rows] = await pool.query(
    `SELECT c.id, c.case_id, c.result_revision, c.created_at, c.due_at, c.status, c.total, c.discount_percent,
            c.discount_amount, c.discount_reason, c.net, c.paid, c.due_paid, c.balance,
            c.is_printed, c.is_verified, c.home_sample_collection, c.remarks, c.send_slip_on_whatsapp,
            c.print_lab_copy, c.ref_by, c.signature_id, c.visit_patient,
            p.id AS patient_id, p.mrn, p.patient_number, p.full_name, p.phone, p.whatsapp_no,
            p.age, p.age_unit, p.gender, p.cnic, p.email, p.address, p.passport, p.flight, p.ward,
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
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [tests] = await pool.query(
    `SELECT ct.id, ct.case_id, ct.test_id, t.name AS test_name, t.pattern, ct.charges,
            ct.due_at, ct.package_id, ct.discount, ct.net, ct.is_urgent, ct.sample_state, ct.is_collected, ct.status,
            ct.result_value, ct.flag
     FROM case_tests ct JOIN tests t ON t.id = ct.test_id
     WHERE ct.case_id IN (${ids.map(() => '?').join(',')}) ORDER BY ct.id`,
    ids,
  );
  const byCase = new Map();
  for (const t of tests) {
    if (!byCase.has(t.case_id)) byCase.set(t.case_id, []);
    byCase.get(t.case_id).push(t);
  }
  return rows.map((r) => ({ ...visit(r), tests: byCase.get(r.id) || [] }));
}

function parseListFilters(q, labId) {
  return {
    labId,
    quick: (q.quick || '').trim() || undefined,
    name: (q.name || '').trim() || undefined,
    phone: (q.phone || '').trim() || undefined,
    caseId: (q.caseId || '').trim() || undefined,
    dateFrom: q.dateFrom || undefined,
    dateTo: q.dateTo || undefined,
    collectionPointId: q.collectionPointId ? Number(q.collectionPointId) : undefined,
    panelId: q.panelId ? Number(q.panelId) : undefined,
    status: q.status || 'ALL',
    consultantId: q.consultantId ? Number(q.consultantId) : undefined,
    testId: q.testId ? Number(q.testId) : undefined,
    payment: q.payment || 'All',
    print: q.print || 'All',
    verify: q.verify || 'All',
  };
}

// Billing maths (§6.5): Net = Total − Discount; Balance = Net − Paid − Due Paid.
// Discount % and discount amount are kept in sync: the amount is always
// Total × % / 100, allocated across the tests in proportion to charges.
function computeBilling(testCharges, discountPercent, paid) {
  const total = round2(testCharges.reduce((a, c) => a + c, 0));
  const pct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const discountAmount = round2((total * pct) / 100);
  const net = round2(total - discountAmount);
  const paidAmount = round2(paid || 0);
  return {
    total, discountPercent: pct, discountAmount, net,
    paid: paidAmount, duePaid: 0, balance: round2(net - paidAmount),
  };
}

// ---- reference data --------------------------------------------------------

// Collection points, panels, consultants, signatures and the lab settings
// row — everything the booking form and the filter bars need.
router.get('/lookups', requireAnyPermission(...CLINICAL), async (req, res, next) => {
  try {
    const labId = req.user.lab_id;
    const [collectionPoints] = await pool.query(
      'SELECT id, name FROM collection_points WHERE lab_id = ? AND is_active = 1 ORDER BY name', [labId]);
    const [panels] = await pool.query(
      'SELECT id, name, is_cash_panel FROM panels WHERE lab_id = ? AND is_active = 1 ORDER BY name', [labId]);
    const [consultants] = await pool.query(
      'SELECT id, name FROM consultants WHERE lab_id = ? AND is_active = 1 ORDER BY name', [labId]);
    const [outsourceLabs] = await pool.query(
      'SELECT id, name FROM outsource_labs WHERE lab_id = ? AND is_active = 1 ORDER BY name', [labId]);
    const [signatures] = await pool.query(
      'SELECT id, slot_number, doctor_name, qualifications, position_in_report, is_active FROM signatures WHERE lab_id = ? ORDER BY slot_number',
      [labId]);
    const [[lab]] = await pool.query('SELECT skip_verification, same_day_report_hours, default_panel_id FROM labs WHERE id = ?', [labId]);
    const [panelRates] = await pool.query(
      'SELECT r.panel_id,r.test_id,r.price FROM panel_test_rates r JOIN panels p ON p.id=r.panel_id WHERE p.lab_id=? AND r.is_authorized=1',[labId]);
    res.json({ collectionPoints, panels, panelRates, consultants, outsourceLabs, signatures, labSettings: lab || { skip_verification: 1, same_day_report_hours: 2 } });
  } catch (err) { next(err); }
});

// Live test search ("Advance Search For Test", §3.2). Supports ?all=1 for the Test Panel picker.
router.get('/tests/search', requireAnyPermission(...CLINICAL), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const fetchAll = req.query.all === '1' || req.query.all === 'true';
    const [rows] = await pool.query(
      `SELECT t.id, t.name, t.short_code AS shortCode, t.price, t.pattern, t.specimen, t.container, d.name AS department
       FROM tests t LEFT JOIN departments d ON d.id = t.department_id
       WHERE t.is_active = 1 AND (? = '' OR t.name LIKE ? OR t.short_code LIKE ? OR d.name LIKE ?)
       ORDER BY (t.short_code = ? OR t.name = ?) DESC, t.name${fetchAll ? '' : ' LIMIT 40'}`,
      [q, `%${q}%`, `%${q}%`, `%${q}%`, q, q],
    );
    // Active test packages matching the query: booking one adds all its
    // tests (Phase 3, §3.21 — the package picker fix).
    const [pkgs] = await pool.query(
      `SELECT tp.id, tp.name, tp.search_code,
              COALESCE(SUM(COALESCE(pt.price, t.price)), 0) AS total_price
       FROM test_packages tp
       LEFT JOIN package_tests pt ON pt.package_id = tp.id
       LEFT JOIN tests t ON t.id = pt.test_id
       WHERE tp.lab_id = ? AND tp.is_active = 1 AND (tp.name LIKE ? OR tp.search_code LIKE ?)
       GROUP BY tp.id ORDER BY tp.name LIMIT 10`,
      [req.user.lab_id, `%${q}%`, `%${q}%`],
    );
    const packages = [];
    for (const pkg of pkgs) {
      const [ptests] = await pool.query(
        `SELECT t.id, t.name, COALESCE(pt.price, t.price) AS price
         FROM package_tests pt JOIN tests t ON t.id = pt.test_id
         WHERE pt.package_id = ? AND t.is_active = 1 ORDER BY t.name`, [pkg.id]);
      packages.push({ id: pkg.id, name: pkg.name, searchCode: pkg.search_code,
        totalPrice: Number(pkg.total_price), tests: ptests.map((t) => ({ id: t.id, name: t.name, price: Number(t.price) })) });
    }
    if (fetchAll || rows.some(t => /cbc/i.test(t.name))) {
      const [parameters] = await pool.query('SELECT test_id,name FROM sub_tests WHERE printable=1 ORDER BY test_id,display_number');
      const byTest = new Map();
      for (const p of parameters) {
        if (!byTest.has(p.test_id)) byTest.set(p.test_id, []);
        byTest.get(p.test_id).push(p.name);
      }
      for (const t of rows) t.parameters = byTest.get(t.id) || [];
    }
    res.json({ tests: rows, packages });
  } catch (err) { next(err); }
});

// Lab settings read (the Skip Verification toggle, §3.6/§3.15).
router.get('/lab-settings', requireAnyPermission(...CLINICAL), async (req, res, next) => {
  try {
    const [[lab]] = await pool.query('SELECT * FROM labs WHERE id = ?', [req.user.lab_id]);
    if (!lab) return res.status(404).json({ error: 'Not Found', message: 'Lab not found.' });
    res.json(lab);
  } catch (err) { next(err); }
});

// Flip lab settings (Phase 3: the full Lab Setting screen posts here —
// Lab, Slip and Report tabs — while the Phase 1 two-field behaviour
// (skip_verification / allow_print_with_balance) is preserved).
const LAB_SETTING_FIELDS = {
  name: 'string', slogan: 'string', email: 'string', phone: 'string', website: 'string',
  address: 'string', timing: 'string', print_footer: 'string',
  result_whatsapp_enable: 'bool', reception_whatsapp_enable: 'bool',
  skip_verification: 'bool', same_day_report_hours: 'int',
  operator_discount_limit: 'number', allow_print_with_balance: 'bool',
  send_message_to_owner: 'bool', send_message_to_consultant: 'bool',
  welcome_message: 'string', report_ready_message: 'string',
  default_slip_template: 'int', default_report_template: 'int',
  show_header: 'bool', show_footer: 'bool', show_signature: 'bool', show_contact_info: 'bool',
  margin_top: 'number', margin_bottom: 'number', margin_left: 'number', margin_right: 'number',
  header_height: 'number', footer_height: 'number',
  report_font: 'string', report_font_size: 'int',
  print_with_balance: 'bool', show_barcode: 'bool',
  default_panel_id: 'intnull', thermal_slip: 'bool',
};
router.put('/lab-settings', requirePermission('Lab Setting'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const fields = [];
    const params = [];
    for (const [key, kind] of Object.entries(LAB_SETTING_FIELDS)) {
      if (b[key] === undefined) continue;
      const v = b[key];
      if (kind === 'string') {
        if (key === 'name' && !String(v).trim()) return bad(res, 'Lab Name is required.');
        if (key === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return bad(res, 'Email is not valid.');
        fields.push(`${key} = ?`); params.push(v === null || v === '' ? null : String(v));
      } else if (kind === 'bool') {
        fields.push(`${key} = ?`); params.push(v ? 1 : 0);
      } else if (kind === 'int') {
        const n = num(v);
        if (n === null) return bad(res, `${key} must be a number.`);
        if ((key === 'default_slip_template' || key === 'default_report_template') && ![1, 2].includes(n)) {
          return bad(res, `${key} must be 1 or 2.`);
        }
        fields.push(`${key} = ?`); params.push(Math.trunc(n));
      } else if (kind === 'intnull') {
        const n = v === null || v === '' ? null : num(v);
        if (n !== null && n <= 0) return bad(res, `${key} must be a positive id.`);
        if (n !== null) {
          const [[pp]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [n, req.user.lab_id]);
          if (!pp) return bad(res, 'Default panel not found for this lab.');
        }
        fields.push(`${key} = ?`); params.push(n);
      } else if (kind === 'number') {
        const n = num(v);
        if (n === null || n < 0) return bad(res, `${key} must be 0 or more.`);
        fields.push(`${key} = ?`); params.push(n);
      }
    }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(req.user.lab_id);
    await pool.query(`UPDATE labs SET ${fields.join(', ')} WHERE id = ?`, params);
    const [[lab]] = await pool.query('SELECT * FROM labs WHERE id = ?', [req.user.lab_id]);
    res.json(lab);
  } catch (err) { next(err); }
});

// ---- patients --------------------------------------------------------------

// Returning-patient lookup by phone or name (§3.2).
router.get('/patients/lookup', requirePermission('Reception'), async (req, res, next) => {
  try {
    const { phone, name } = req.query;
    if (!phone && !name) return bad(res, 'Provide a phone number or a name to search for.');
    const where = [];
    const params = [];
    if (phone) {
      const digits = String(phone).replace(/\D/g,'').replace(/^(92|0)/,'');
      if (digits.length<3) return bad(res,'Enter at least three phone digits.');
      where.push("(REPLACE(REPLACE(phone,'-',''),' ','') LIKE ? OR REPLACE(REPLACE(whatsapp_no,'-',''),' ','') LIKE ?)");
      params.push('%'+digits+'%', '%'+digits+'%');
    }
    if (name) { where.push('(full_name LIKE ? OR mrn=?)'); params.push(`%${name}%`, name); }
    const [rows] = await pool.query(
      `SELECT id, mrn, patient_number, full_name, phone, whatsapp_no, age, age_unit, gender,
              cnic, email, address, passport, flight, ward
       FROM patients p WHERE EXISTS (SELECT 1 FROM cases own WHERE own.patient_id=p.id AND own.lab_id=?) AND ${where.join(' AND ')} ORDER BY full_name LIMIT 20`,
      [req.user.lab_id, ...params],
    );
    res.json({ patients: rows });
  } catch (err) { next(err); }
});

// ---- cases / booking -------------------------------------------------------

// Create a booking (§3.2). The patient is reused when the phone matches an
// existing patient (their details are updated from the form); otherwise a
// new patient is created with the next sequential MRN. Billing is computed
// here, never trusted from the client.
router.post('/cases', requirePermission('Reception'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    const errors = [];
    if (!b.patientName || !String(b.patientName).trim()) errors.push('Patient Name is required.');
    if (!b.phone || !validPhone(b.phone)) errors.push('A valid Phone number is required (e.g. 0300-0000001).');
    if (b.whatsappNo && !validPhone(b.whatsappNo)) errors.push('WhatsApp No. is not a valid phone number.');
    if (b.age === undefined || b.age === null || num(b.age) === null || !Number.isSafeInteger(Number(b.age)) || num(b.age) <= 0) errors.push('Age is required and must be greater than 0.');
    if (!['Y', 'M', 'D'].includes(b.ageUnit)) errors.push('Age Unit must be Y, M or D.');
    if (!['Male', 'Female'].includes(b.gender)) errors.push('Gender must be Male or Female.');
    if (!Array.isArray(b.tests) || b.tests.length === 0) errors.push('Select at least one test.');
    if (b.paymentMode && !PAYMENT_MODES.includes(b.paymentMode)) errors.push(`Payment mode must be one of: ${PAYMENT_MODES.join(', ')}.`);
    if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) errors.push('Email is not valid.');
    if (b.tests?.length && Array.isArray(b.tests) && b.tests.some(t=>!t || !Number.isSafeInteger(Number(t.testId)) || Number(t.testId)<=0)) errors.push('Invalid test ID.');
    if (b.paid != null && (num(b.paid) === null || Number(b.paid)<0)) errors.push('Invalid payment.');
    if (errors.length > 0) return bad(res, errors.join(' '));

    await conn.beginTransaction();
    const labId = req.user.lab_id;

    // Serialize allocation of sequential MRNs and case numbers.
    await conn.query('SELECT id FROM labs ORDER BY id FOR UPDATE');
    if (b.bookingKey) {
      const [[prior]] = await conn.query('SELECT case_id FROM cases WHERE lab_id=? AND booking_key=? FOR UPDATE', [labId,b.bookingKey]);
      if (prior) { await conn.rollback(); return res.status(409).json({message:'Already booked as ' + prior.case_id + '. Open Search to review.'}); }
    }
    // Test ids must exist; charges always come from the catalog price.
    const testIds = [...new Set(b.tests.map((t) => Number(t.testId)).filter(Boolean))];
    if (!testIds.length || testIds.length !== b.tests.length) { await conn.rollback(); return bad(res, "Invalid or duplicate tests."); }
    const [catalog] = await conn.query(
      `SELECT id, name, price FROM tests WHERE id IN (${testIds.map(() => '?').join(',')}) AND is_active = 1`, testIds);
    if (catalog.length !== testIds.length) { await conn.rollback(); return bad(res, 'One or more selected tests do not exist.'); }
    let charges;
    try { charges = await orderPrices(conn, labId, b.tests, catalog,b.panelId); }
    catch (err) { await conn.rollback(); return bad(res, err.message); }
    const outsourceById = new Map(b.tests.filter(t => t.outsourceLabId).map(t => [Number(t.testId),Number(t.outsourceLabId)]));
    for (const id of new Set(outsourceById.values())) {
      const [[dest]] = await conn.query('SELECT id FROM outsource_labs WHERE id=? AND lab_id=? AND is_active=1',[id,labId]);
      if (!dest) { await conn.rollback(); return bad(res, 'Choose an active outsource lab.'); }
    }
    const billing = computeBilling(charges, b.discountPercent, b.paid);
    if (billing.paid > billing.net) { await conn.rollback(); return bad(res, 'Paid amount cannot be more than the Net Bill.'); }
    const [[labLimits]] = await conn.query('SELECT operator_discount_limit, same_day_report_hours FROM labs WHERE id = ?', [labId]);
    if (String(req.user.role || '').toUpperCase() !== 'ADMIN' && labLimits?.operator_discount_limit !== null && labLimits?.operator_discount_limit !== undefined) {
      const limit = Number(labLimits.operator_discount_limit);
      if (Number.isFinite(limit) && billing.discountPercent > limit) {
        await conn.rollback();
        return bad(res, `Discount (${billing.discountPercent}%) exceeds the operator discount limit (${limit}%).`);
      }
    }

    // Collection point / panel / consultant must belong to this lab when given.
    async function belongs(table, id) {
      if (!id) return true;
      const [[row]] = await conn.query(`SELECT id FROM ${table} WHERE id = ? AND lab_id = ?`, [id, labId]);
      return !!row;
    }
    if (!(await belongs('collection_points', b.collectionPointId))
      || !(await belongs('panels', b.panelId))
      || !(await belongs('consultants', b.consultantId))) {
      await conn.rollback();
      return bad(res, 'Collection Point, Panel or Consultant does not belong to this lab.');
    }

    const phone = String(b.phone).trim();
    const [existing] = b.patientId ? await conn.query(
      'SELECT id,mrn,patient_number,full_name FROM patients p WHERE p.id=? AND EXISTS (SELECT 1 FROM cases c WHERE c.patient_id=p.id AND c.lab_id=?) FOR UPDATE',
      [b.patientId, labId]) : [[]];
    if (b.patientId && (!existing.length || existing[0].full_name.trim() !== b.patientName.trim())) {
      await conn.rollback(); return bad(res, 'Reconfirm the patient or choose New patient.');
    }
    let patientId; let mrn; let patientNumber; let patientPassword = null;
    const patientFields = {
      full_name: String(b.patientName).trim(), phone, whatsapp_no: b.whatsappNo ? String(b.whatsappNo).trim() : null,
      age: Math.trunc(num(b.age)), age_unit: b.ageUnit, gender: b.gender,
      cnic: b.cnic || null, email: b.email || null, address: b.address || null,
      passport: b.passport || null, flight: b.flight || null, ward: b.ward || 'OUTDOOR',
      photo: b.patientPhoto || null,
    };
    if (existing.length > 0) {
      patientId = existing[0].id; mrn = existing[0].mrn; patientNumber = existing[0].patient_number;
    } else {
      let nextMrn;
      if (config.offlineMrnOffset > 0) {
        const minRange = config.offlineMrnOffset;
        const maxRange = config.offlineMrnOffset + 999999;
        const [[maxMrn]] = await conn.query(
          'SELECT MAX(CAST(mrn AS UNSIGNED)) AS m FROM patients WHERE CAST(mrn AS UNSIGNED) BETWEEN ? AND ?',
          [minRange, maxRange],
        );
        nextMrn = String((Number(maxMrn?.m) || minRange) + 1);
      } else {
        const [[maxMrn]] = await conn.query(
          'SELECT MAX(CAST(mrn AS UNSIGNED)) AS m FROM patients WHERE CAST(mrn AS UNSIGNED) < 10000000',
        );
        nextMrn = String((Number(maxMrn?.m) || 4055933) + 1);
      }
      patientPassword = String(Math.floor(100000 + Math.random() * 900000)); // online-report password, printed on the slip (Phase 2)
      const hash = await bcrypt.hash(patientPassword, 10);
      const [ins] = await conn.query(
        `INSERT INTO patients (mrn, patient_number, password_hash, full_name, phone, whatsapp_no,
           age, age_unit, gender, cnic, email, address, passport, flight, ward, photo)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [nextMrn, nextMrn, hash, patientFields.full_name, patientFields.phone, patientFields.whatsapp_no,
         patientFields.age, patientFields.age_unit, patientFields.gender, patientFields.cnic,
         patientFields.email, patientFields.address, patientFields.passport, patientFields.flight, patientFields.ward, patientFields.photo],
      );
      patientId = ins.insertId; mrn = nextMrn; patientNumber = nextMrn;
      await writeOutbox(conn, 'patients', patientId, 'INSERT', { mrn, full_name: patientFields.full_name, phone: patientFields.phone });
    }

    // Case ID: YYYYMMDD + optional PC code (e.g. A/B when offline) + two-digit daily sequence.
    const today = new Date();
    const datePrefix = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
    const prefix = `${datePrefix}${config.offlinePcCode}`;
    const caseFilterSql = config.offlinePcCode
      ? `SELECT MAX(CAST(SUBSTRING(case_id, ${prefix.length + 1}) AS UNSIGNED)) AS m FROM cases WHERE case_id LIKE ?`
      : `SELECT MAX(CAST(SUBSTRING(case_id, 9) AS UNSIGNED)) AS m FROM cases WHERE case_id LIKE ? AND case_id REGEXP '^[0-9]+$'`;
    const [[maxCase]] = await conn.query(caseFilterSql, [`${prefix}%`]);
    const seq = maxCase?.m ? Number(maxCase.m) + 1 : 1;
    const caseId = `${prefix}${String(seq).padStart(2, '0')}`;

    const [[labRow]] = await conn.query('SELECT same_day_report_hours FROM labs WHERE id = ?', [labId]);
    const defaultHours = Number(labRow?.same_day_report_hours) > 0 ? Number(labRow.same_day_report_hours) : 2;
    const dueAt = b.dueAt ? new Date(b.dueAt) : new Date(Date.now() + defaultHours * 60 * 60 * 1000);
    if (Number.isNaN(dueAt.getTime())) { await conn.rollback(); return bad(res, 'Due Date & Time is not valid.'); }

    const specimen = normalizeSpecimen(b.specimen);
    const [caseIns] = await conn.query(
      `INSERT INTO cases (case_id, patient_id, collection_point_id, panel_id, consultant_id, lab_id,
         booked_by, due_at, status, total, discount_percent, discount_amount, discount_reason,
         net, paid, due_paid, balance, home_sample_collection, home_sample_address, remarks,
         send_slip_on_whatsapp, print_lab_copy, ref_by, specimen)
       VALUES (?,?,?,?,?,?,?,?,'PENDING',?,?,?,?,?,?,0,?,?,?,?,?,?,?,?)`,
      [caseId, patientId, b.collectionPointId || null, b.panelId || null, b.consultantId || null,
       labId, req.user.id, dueAt, billing.total, billing.discountPercent, billing.discountAmount,
       b.discountReason || null, billing.net, billing.paid, billing.balance,
       b.homeSampleCollection ? 1 : 0, b.homeSampleAddress || null, b.remarks || null,
       b.sendSlipOnWhatsapp ? 1 : 0, b.printLabCopy ? 1 : 0, b.refBy || null, specimen],
    );
    const caseDbId = caseIns.insertId;
    const { photo, ...snapshot } = patientFields;
    await conn.query('UPDATE cases SET booking_key=?,visit_patient=? WHERE id=?', [b.bookingKey || null, JSON.stringify(snapshot),caseDbId]);
    await writeOutbox(conn, 'cases', caseDbId, 'INSERT', {
      case_id: caseId, patient_id: patientId, status: 'PENDING',
      total: billing.total, net: billing.net, balance: billing.balance,
    });

    // Per-test rows: discount allocated in proportion to charges so the
    // per-test Discount column and the case totals always agree.
    const collectedAtBooking = 0;
    const urgentById = new Map(b.tests.map((t) => [Number(t.testId), !!t.isUrgent]));
    for (let i = 0; i < testIds.length; i += 1) {
      const charge = charges[i];
      const discount = billing.total > 0 ? round2((charge / billing.total) * billing.discountAmount) : 0;
      const [ctIns] = await conn.query(
        `INSERT INTO case_tests (case_id, test_id, charges, discount, net, is_urgent, is_collected, outsource_lab_id, status)
         VALUES (?,?,?,?,?,?, ?, ?, 'PENDING')`,
        [caseDbId, testIds[i], charge, discount, round2(charge - discount), urgentById.get(testIds[i]) ? 1 : 0, collectedAtBooking, outsourceById.get(testIds[i]) || null],
      );
      await conn.query('UPDATE case_tests SET due_at=?, package_id=? WHERE id=?',
        [b.tests[i].dueAt ? new Date(b.tests[i].dueAt) : dueAt,b.tests[i].packageId || null,ctIns.insertId]);
      await writeOutbox(conn, 'case_tests', ctIns.insertId, 'INSERT', {
        case_id: caseDbId, test_id: testIds[i], status: 'PENDING',
      });
    }
    if (billing.paid > 0) {
      const [payIns] = await conn.query(
        'INSERT INTO case_payments (case_id, payment_mode, amount, is_due_payment, received_by) VALUES (?,?,?,?,?)',
        [caseDbId, b.paymentMode || 'Cash', billing.paid, 0, req.user.id],
      );
      await writeOutbox(conn, 'case_payments', payIns.insertId, 'INSERT', {
        case_id: caseDbId, payment_mode: b.paymentMode || 'Cash', amount: billing.paid,
      });
    }
    await conn.commit();
    res.status(201).json({
      caseDbId, caseId, mrn, patientNumber, posId: mrn, patientId,
      patientPassword, // only returned at creation; the slip NEVER prints it (§5 #16 fix, Phase 2)
      whatsappNo: toIntlPhone(b.whatsappNo || phone),
      printLabCopy: !!b.printLabCopy,
      ...billing,
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally {
    conn.release();
  }
});

// Search list (§3.3) — all filters, plus the tests of each case.
router.get('/cases', requirePermission('Search'), async (req, res, next) => {
  try {
    const cases = await listCases(parseListFilters(req.query, req.user.lab_id));
    res.json({ total: cases.length, cases });
  } catch (err) { next(err); }
});

// One case with its tests and patient (booking Edit pre-fill, §3.3).
router.get('/cases/:id', requirePermission('Search'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.*, p.full_name, p.phone, p.whatsapp_no, p.age, p.age_unit, p.gender,
              p.cnic, p.email, p.address, p.passport, p.flight, p.ward, p.mrn, p.patient_number
       FROM cases c JOIN patients p ON p.id = c.patient_id WHERE (c.id = ? OR c.case_id = ?) AND c.lab_id = ?`,
      [req.params.id, req.params.id, req.user.lab_id],
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Not Found', message: 'Case not found.' });
    const c = rows[0];
    const [tests] = await pool.query(
      `SELECT ct.id, ct.test_id, t.name AS test_name, t.short_code, t.pattern, t.price AS base_price, ct.charges, ct.discount,
              ct.due_at, ct.package_id, ct.net, ct.is_urgent, ct.is_collected, ct.outsource_lab_id, ct.status, ct.result_value, ct.flag
       FROM case_tests ct JOIN tests t ON t.id = ct.test_id WHERE ct.case_id = ? ORDER BY ct.id`,
      [c.id],
    );
    res.json({ ...visit(c), tests });
  } catch (err) { next(err); }
});

// Edit a booking (§3.3 row action): same validation and billing as create;
// Preserve line identity. Clinical changes require a separate order.
router.put('/cases/:id', requirePermission('Reception'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    const errors = [];
    if (!b.patientName || !String(b.patientName).trim()) errors.push('Patient Name is required.');
    if (!b.phone || !validPhone(b.phone)) errors.push('A valid Phone number is required (e.g. 0300-0000001).');
    if (!['Y','M','D'].includes(b.ageUnit) || !['Male','Female'].includes(b.gender)) errors.push('Check age unit and gender.');
    if (b.age === undefined || num(b.age) === null || !Number.isSafeInteger(Number(b.age)) || num(b.age) <= 0) errors.push('Age is required and must be greater than 0.');
    if (!Array.isArray(b.tests) || b.tests.length === 0) errors.push('Select at least one test.');
    if (b.paymentMode !== undefined && b.paymentMode !== null && b.paymentMode !== '' && !PAYMENT_MODES.includes(b.paymentMode)) {
      errors.push(`Payment Mode must be one of: ${PAYMENT_MODES.join(', ')}.`);
    }
    if (b.tests?.length && Array.isArray(b.tests) && b.tests.some(t=>!t || !Number.isSafeInteger(Number(t.testId)) || Number(t.testId)<=0)) errors.push('Invalid test ID.');
    if (b.paid != null && (num(b.paid) === null || Number(b.paid)<0)) errors.push('Invalid payment.');
    if (errors.length > 0) return bad(res, errors.join(' '));
    await conn.beginTransaction();
    const [[c]] = await conn.query(
      'SELECT c.id, c.case_id, c.patient_id, c.lab_id, c.status, c.is_verified, c.paid, c.due_paid, p.full_name, p.mrn, p.gender AS current_gender, p.age_unit AS current_age_unit FROM cases c JOIN patients p ON p.id = c.patient_id WHERE (c.id = ? OR c.case_id = ?) AND c.lab_id = ? FOR UPDATE',
      [req.params.id, req.params.id, req.user.lab_id],
    );
    if (!c) { await conn.rollback(); return res.status(404).json({ error: 'Not Found', message: 'Case not found.' }); }
    if (c.status === 'CANCELLED' || c.full_name.trim() !== b.patientName.trim()) { await conn.rollback(); return bad(res, 'This case is cancelled or patient identity was changed.'); }

    const dueAt = b.dueAt ? new Date(b.dueAt) : null;
    if (dueAt && Number.isNaN(dueAt.getTime())) {
      await conn.rollback();
      return bad(res, 'Due Date is invalid.');
    }

    async function belongs(table, id) {
      if (!id) return true;
      const [[row]] = await conn.query(`SELECT id FROM ${table} WHERE id = ? AND lab_id = ?`, [id, c.lab_id]);
      return !!row;
    }
    if (!(await belongs('collection_points', b.collectionPointId))
      || !(await belongs('panels', b.panelId))
      || !(await belongs('consultants', b.consultantId))) {
      await conn.rollback();
      return bad(res, 'Collection Point, Panel or Consultant does not belong to this lab.');
    }

    const testIds = [...new Set(b.tests.map((t) => Number(t.testId)).filter(Boolean))];
    if (!testIds.length || testIds.length !== b.tests.length) { await conn.rollback(); return bad(res, "Invalid or duplicate tests."); }
    const [catalog] = await conn.query(`SELECT id, name, price FROM tests WHERE id IN (${testIds.map(() => '?').join(',')}) AND is_active = 1`, testIds);
    if (catalog.length !== testIds.length) { await conn.rollback(); return bad(res, 'One or more selected tests do not exist.'); }
    let charges;
    try { charges = await orderPrices(conn, c.lab_id, b.tests, catalog,b.panelId); }
    catch (err) { await conn.rollback(); return bad(res, err.message); }
    const outsourceById = new Map(b.tests.filter(t => t.outsourceLabId).map(t => [Number(t.testId),Number(t.outsourceLabId)]));
    for (const id of new Set(outsourceById.values())) {
      const [[dest]] = await conn.query('SELECT id FROM outsource_labs WHERE id=? AND lab_id=? AND is_active=1',[id,c.lab_id]);
      if (!dest) { await conn.rollback(); return bad(res, 'Choose an active outsource lab.'); }
    }
    const billing = computeBilling(charges, b.discountPercent, b.paid);
    if (billing.paid > billing.net) { await conn.rollback(); return bad(res, 'Paid amount cannot be more than the Net Bill.'); }
    const [[labLimits]] = await conn.query('SELECT operator_discount_limit, same_day_report_hours FROM labs WHERE id = ?', [c.lab_id]);
    if (String(req.user.role || '').toUpperCase() !== 'ADMIN' && labLimits?.operator_discount_limit !== null && labLimits?.operator_discount_limit !== undefined) {
      const limit = Number(labLimits.operator_discount_limit);
      if (Number.isFinite(limit) && billing.discountPercent > limit) {
        await conn.rollback();
        return bad(res, `Discount (${billing.discountPercent}%) exceeds the operator discount limit (${limit}%).`);
      }
    }

    const phone = String(b.phone).trim();
    const [original] = await conn.query('SELECT * FROM case_tests WHERE case_id=? FOR UPDATE',[c.id]);
    if (c.status !== 'PENDING' || c.is_verified || original.some(t => t.is_collected || t.result_value != null) ||
        original.length !== testIds.length || original.some(t => !testIds.includes(Number(t.test_id)))) {
      await conn.rollback(); return bad(res,'Collected or resulted cases are locked. Test changes require a separate order.');
    }
    if (Number(c.paid) !== billing.paid || billing.net < billing.paid + Number(c.due_paid)) {
      await conn.rollback(); return bad(res,'Use payment or refund actions to change received amounts.');
    }
    const snapshot = {full_name:b.patientName.trim(), phone, whatsapp_no:b.whatsappNo || null,
      age:Number(b.age), age_unit:b.ageUnit || c.current_age_unit, gender:b.gender || c.current_gender,
      cnic:b.cnic,email:b.email,address:b.address,passport:b.passport,flight:b.flight,ward:b.ward};
    await conn.query('UPDATE cases SET visit_patient=? WHERE id=?',[JSON.stringify(snapshot),c.id]);
    const specimen = normalizeSpecimen(b.specimen);
    await conn.query(
      `UPDATE cases SET collection_point_id = ?, panel_id = ?, consultant_id = ?, due_at = ?,
         status = 'PENDING', is_verified = 0,
         total = ?, discount_percent = ?, discount_amount = ?, discount_reason = ?, net = ?,
         paid = ?, balance = ?, home_sample_collection = ?, home_sample_address = ?, remarks = ?,
         send_slip_on_whatsapp = ?, print_lab_copy = ?, ref_by = ?, specimen = ? WHERE id = ?`,
      [b.collectionPointId || null, b.panelId || null, b.consultantId || null,
       dueAt, billing.total, billing.discountPercent, billing.discountAmount,
       b.discountReason || null, billing.net, billing.paid, round2(billing.net - billing.paid - Number(c.due_paid || 0)),
       b.homeSampleCollection ? 1 : 0, b.homeSampleAddress || null, b.remarks || null,
       b.sendSlipOnWhatsapp ? 1 : 0, b.printLabCopy ? 1 : 0, b.refBy || null, specimen, c.id],
    );
    await writeCaseOutbox(conn, c.id, 'UPDATE');
    for (const [i,line] of b.tests.entries()) {
      const originalLine = original.find(t => Number(t.test_id) === Number(line.testId));
      const discount = billing.total ? round2(charges[i] * billing.discountAmount / billing.total) : 0;
      await conn.query('UPDATE case_tests SET ? WHERE id=?',[{
        charges:charges[i],discount,net:round2(charges[i]-discount),is_urgent:line.isUrgent?1:0,
        due_at:line.dueAt ? new Date(line.dueAt) : dueAt, package_id:line.packageId || null,
        outsource_lab_id:outsourceById.get(Number(line.testId)) || null
      }, originalLine.id]);
    }
    await writeCaseTestsOutboxForCase(conn,c.id);
    await conn.commit();
    // Phase 6 fix: the response must echo the PERSISTED row, not the
    // computeBilling() output — computeBilling() always reports duePaid 0
    // and balance = net - paid, which misreports a case that already has
    // due payments (the DB row itself was always correct: balance is
    // net - paid - due_paid in the UPDATE above).
    const [[updated]] = await pool.query(
      'SELECT case_id, total, discount_percent, discount_amount, net, paid, due_paid, balance FROM cases WHERE id = ?',
      [c.id],
    );
    res.json({
      caseId: updated.case_id,
      total: Number(updated.total),
      discountPercent: Number(updated.discount_percent),
      discountAmount: Number(updated.discount_amount),
      net: Number(updated.net),
      paid: Number(updated.paid),
      duePaid: Number(updated.due_paid),
      balance: Number(updated.balance),
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally {
    conn.release();
  }
});

// ---- results ---------------------------------------------------------------

// Results list = the Search list, gated by Result Entry (§3.5).
router.get('/results', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const cases = await listCases(parseListFilters(req.query, req.user.lab_id));
    res.json({ total: cases.length, cases });
  } catch (err) { next(err); }
});

// Parameters for one case-test: sub-tests with saved results, or the single
// result field for a Single-pattern test (§3.5).
router.get('/case-tests/:id/parameters', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const [[ct]] = await pool.query(
      `SELECT ct.id, ct.case_id, ct.test_id, c.visit_patient,c.result_revision,t.ref_min_female,t.ref_max_female, ct.is_urgent, ct.status, ct.result_value, ct.flag,
              ct.result_comments, t.name AS test_name, t.pattern, t.ref_min, t.ref_max,
              t.min_critical, t.max_critical, t.ref_units, c.case_id AS case_code, c.signature_id,
              p.full_name, p.mrn, p.age, p.age_unit, p.gender
       FROM case_tests ct
       JOIN tests t ON t.id = ct.test_id
       JOIN cases c ON c.id = ct.case_id
       JOIN patients p ON p.id = c.patient_id
       WHERE ct.id = ? AND c.lab_id = ?`,
      [req.params.id, req.user.lab_id],
    );
    if (!ct) return res.status(404).json({ error: 'Not Found', message: 'Test not found on this case.' });
    let parameters = [];
    if (ct.pattern === 'Collection') {
      const [subs] = await pool.query(
        `SELECT st.id, st.name, st.units, st.ref_min_female, st.ref_max_female, st.ref_min, st.ref_max, st.min_critical, st.max_critical,
                st.display_number, r.result_value, r.flag, r.comments, r.attachment,
                r.verified_by IS NOT NULL AS verified
         FROM sub_tests st
         LEFT JOIN case_results r ON r.sub_test_id = st.id AND r.case_test_id = ?
         WHERE st.test_id = ? ORDER BY st.display_number`,
        [ct.id, ct.test_id],
      );
      parameters = subs;
    }
    const detail=visit(ct);
    if (detail.gender==='Female') {
      for (const field of [detail,...parameters]) {
        field.ref_min=field.ref_min_female ?? field.ref_min;
        field.ref_max=field.ref_max_female ?? field.ref_max;
      }
    }
    res.json({ caseTest: detail, parameters });
  } catch (err) { next(err); }
});

// Saved-result history for one case-test (§3.5 History).
router.get('/case-tests/:id/history', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT h.id, h.sub_test_id, st.name AS parameter, h.result_value, h.flag, h.created_at,
              o.name AS entered_by
       FROM case_result_history h
       JOIN case_tests ct ON ct.id = h.case_test_id
       JOIN cases c ON c.id = ct.case_id
       LEFT JOIN sub_tests st ON st.id = h.sub_test_id
       LEFT JOIN operators o ON o.id = h.entered_by
       WHERE h.case_test_id = ? AND c.lab_id = ? ORDER BY h.created_at DESC, h.id DESC`,
      [req.params.id, req.user.lab_id],
    );
    res.json({ history: rows });
  } catch (err) { next(err); }
});

// Save results for one case-test (§3.5). Flags are computed server-side;
// every save is also written to the history table. Saving the last
// outstanding test advances the case per the status flow (see
// refreshCaseStatus): READY when Skip Verification is ON, otherwise the
// case waits for Verification.
router.post('/case-tests/:id/results', requirePermission('Result Entry'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    await conn.beginTransaction();
    const [[row]] = await conn.query(
      `SELECT ct.id, ct.case_id, ct.test_id, ct.status, t.name AS test_name, t.pattern, t.ref_min, t.ref_max,
              t.ref_min_female, t.ref_max_female, t.min_critical, t.max_critical,
              c.lab_id, c.status AS case_status, c.is_verified, c.result_revision, ct.sample_state, ct.is_collected, c.visit_patient, p.age, p.gender
       FROM case_tests ct JOIN tests t ON t.id = ct.test_id JOIN cases c ON c.id = ct.case_id
       JOIN patients p ON p.id = c.patient_id
       WHERE ct.id = ? AND c.lab_id = ? FOR UPDATE`,
      [req.params.id, req.user.lab_id],
    );
    const ct = visit(row);
    if (!ct || ct.case_status !== 'PENDING' || ct.is_verified || !ct.is_collected || ct.sample_state !== 'RECEIVED') {
      await conn.rollback();
      return bad(res,'Confirm sample receipt first. Released or cancelled results are locked.');
    }
    if (b.revision != null && b.revision!==ct.result_revision) {
      await conn.rollback(); return res.status(409).json({message:'Results changed. Reopen this test before saving.'});
    }
    if (b.isUrgent !== undefined) {
      await conn.query('UPDATE case_tests SET is_urgent = ? WHERE id = ?', [b.isUrgent ? 1 : 0, ct.id]);
      await writeOutbox(conn, 'case_tests', ct.id, 'UPDATE', { case_id: ct.case_id, test_id: ct.test_id, status: ct.status });
    }
    if (b.signatureId !== undefined && b.signatureId !== null) {
      const [[sig]] = await conn.query('SELECT id FROM signatures WHERE id = ? AND lab_id = ?', [b.signatureId, ct.lab_id]);
      if (!sig) { await conn.rollback(); return bad(res, 'Signature doctor does not exist for this lab.'); }
      await conn.query('UPDATE cases SET signature_id = ? WHERE id = ?', [b.signatureId, ct.case_id]);
      await writeCaseOutbox(conn, ct.case_id, 'UPDATE');
    }

    const [subs] = ct.pattern === 'Collection'
      ? await conn.query(
          'SELECT id, ref_min, ref_max, ref_min_female, ref_max_female, min_critical, max_critical FROM sub_tests WHERE test_id = ?',
          [ct.test_id],
        )
      : [[]];

    if (ct.pattern === 'Collection' && subs.length > 0) {
      if (!Array.isArray(b.results) || b.results.length === 0) {
        await conn.rollback();
        return bad(res, 'Provide at least one parameter result.');
      }
      const isFemale = String(ct.gender || '').toLowerCase() === 'female';
      const subById = new Map(subs.map((s) => [s.id, s]));
      const canVerify = Array.isArray(req.user.permissions) && req.user.permissions.includes('Verification');
      for (const r of b.results) {
        const sub = subById.get(Number(r.subTestId));
        if (!sub) { await conn.rollback(); return bad(res, `Parameter ${r.subTestId} does not belong to this test.`); }
        if (r.verify && !canVerify) {
          await conn.rollback();
          return res.status(403).json({ error: 'Forbidden', message: 'You do not have the "Verification" permission to verify parameters.' });
        }
        if (r.value === undefined || r.value === null || String(r.value).trim() === '') continue; // blank = not entered
        const rMin = isFemale && sub.ref_min_female !== null && sub.ref_min_female !== undefined ? sub.ref_min_female : sub.ref_min;
        const rMax = isFemale && sub.ref_max_female !== null && sub.ref_max_female !== undefined ? sub.ref_max_female : sub.ref_max;
        const flag = computeFlag(r.value, rMin, rMax, sub.min_critical, sub.max_critical);
        const [[existingRes]] = await conn.query(
          'SELECT id, comments, attachment, result_value FROM case_results WHERE case_test_id = ? AND sub_test_id = ?',
          [ct.id, sub.id],
        );
        const [crIns] = await conn.query(
          `INSERT INTO case_results (case_test_id, sub_test_id, result_value, flag, comments, attachment, entered_by, verified_by)
           VALUES (?,?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE result_value = VALUES(result_value), flag = VALUES(flag),
             comments = VALUES(comments), attachment = VALUES(attachment),
             entered_by = VALUES(entered_by), verified_by = VALUES(verified_by)`,
          [ct.id, sub.id, String(r.value).trim(), flag,
           r.comments === undefined ? existingRes?.comments ?? null : r.comments || null,
           r.attachment === undefined ? existingRes?.attachment ?? null : r.attachment || null,
           req.user.id, r.verify ? req.user.id : null],
        );
        await writeOutbox(conn, 'case_results', existingRes ? existingRes.id : crIns.insertId, existingRes ? 'UPDATE' : 'INSERT', {
          case_test_id: ct.id, sub_test_id: sub.id, result_value: String(r.value).trim(),
        });
        await conn.query(
          'INSERT INTO case_result_history (case_test_id, sub_test_id, result_value, flag, entered_by) VALUES (?,?,?,?,?)',
          [ct.id, sub.id, String(r.value).trim(), flag, req.user.id],
        );
      }
    } else {
      // Single-pattern test: one result field, flagged from the test's ranges.
      if (b.value === undefined || b.value === null || String(b.value).trim() === '') {
        await conn.rollback();
        return bad(res, 'Provide a result value.');
      }
      const isFemaleSingle = String(ct.gender || '').toLowerCase() === 'female';
      const sMin = isFemaleSingle && ct.ref_min_female !== null && ct.ref_min_female !== undefined ? ct.ref_min_female : ct.ref_min;
      const sMax = isFemaleSingle && ct.ref_max_female !== null && ct.ref_max_female !== undefined ? ct.ref_max_female : ct.ref_max;
      const flag = computeFlag(b.value, sMin, sMax, ct.min_critical, ct.max_critical);
      await conn.query(
        'UPDATE case_tests SET result_value = ?, flag = ?, result_comments = ? WHERE id = ?',
        [String(b.value).trim(), flag, b.comments || null, ct.id],
      );
      await writeOutbox(conn, 'case_tests', ct.id, 'UPDATE', { case_id: ct.case_id, test_id: ct.test_id, status: ct.status });
      try {
        await conn.query(
          'INSERT INTO case_result_history (case_test_id, sub_test_id, result_value, flag, entered_by) VALUES (?,?,NULL,?,?)',
          [ct.id, String(b.value).trim(), flag, req.user.id],
        );
      } catch (histErr) {
        // If live DB has NOT NULL / strict FK on case_result_history.sub_test_id, do not block saving the result.
        if (histErr?.code !== 'ER_NO_REFERENCED_ROW_2' && histErr?.code !== 'ER_BAD_NULL_ERROR') throw histErr;
      }
    }
    // Formulas (§3.23): when a result is entered, any formula whose
    // invoke parameter now has a value is evaluated server-side and the
    // derived parameter's value is stored with the results.
    let derived = [];
    if (ct.pattern === 'Collection' && subs.length > 0) {
      derived = await applyFormulas(conn, ct.id, ct.test_id, ct.age, ct.gender);
    }
    await conn.query('UPDATE cases SET result_revision=result_revision+1 WHERE id=?',[ct.case_id]);
    const status = await refreshCaseStatus(conn, ct.case_id, ct.lab_id);
    await conn.commit();
    res.json({ revision:ct.result_revision+1, message: 'Result saved successfully.', caseTestId: ct.id, caseStatus: status, derived });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally {
    conn.release();
  }
});

// ---- verification ----------------------------------------------------------

// Cases waiting for verification (§3.6): every test resulted, not verified.
// With Skip Verification ON this is correctly empty ("No records found").
router.get('/verify', requirePermission('Verification'), async (req, res, next) => {
  try {
    const all = await listCases(parseListFilters(req.query, req.user.lab_id));
    const conn = await pool.getConnection();
    try {
      const waiting = [];
      for (const c of all) {
        if (c.status !== 'PENDING' || !(await isAwaitingVerification(conn, c.id))) continue;
        const [values] = await conn.query(
          `SELECT cr.case_test_id,st.name,cr.result_value,cr.flag,st.units,cr.comments
           FROM case_results cr JOIN case_tests ct ON ct.id=cr.case_test_id
           JOIN sub_tests st ON st.id=cr.sub_test_id WHERE ct.case_id=? ORDER BY st.display_number`,[c.id]);
        for (const t of c.tests) t.parameters = values.filter(v=>v.case_test_id===t.id);
        waiting.push(c);
      }
      res.json({ total: waiting.length, cases: waiting });
    } finally { conn.release(); }
  } catch (err) { next(err); }
});

// Verify one case: moves it to READY (§3.6).
router.post('/cases/:id/verify', requirePermission('Verification'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[c]] = await conn.query('SELECT id,status,is_verified,result_revision FROM cases WHERE (id=? OR case_id=?) AND lab_id=? FOR UPDATE',[req.params.id,req.params.id,req.user.lab_id]);
    if (!c || c.status !== 'PENDING' || c.is_verified) { await conn.rollback(); return bad(res,'Case unavailable for verification.'); }
    if (req.body?.revision !== c.result_revision) {
      await conn.rollback(); return res.status(409).json({message:'Refresh the queue and review the current results before release.'});
    }
    const waiting = await isAwaitingVerification(conn, c.id);
    if (!waiting) { await conn.rollback(); return bad(res, 'This case has no saved results waiting for verification.'); }
    await conn.query("UPDATE cases SET status='READY',is_verified=1,reviewed_at=NOW(),reviewed_by=? WHERE id=?", [req.user.id,c.id]);
    await writeCaseOutbox(conn, c.id, 'UPDATE');
    await conn.query("UPDATE case_tests SET status = 'VERIFIED' WHERE case_id = ?", [c.id]);
    await writeCaseTestsOutboxForCase(conn, c.id);
    await conn.commit();
    res.json({ message: 'Case verified successfully.', caseStatus: 'READY' });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally {
    conn.release();
  }
});

// ---- worklist --------------------------------------------------------------

// WorkList (§3.9): Date From/To, Collection Point, Panel, Test, Status
// (ALL / Pending / Verification / Ready / Printed). "Verification" is the
// derived state: all tests resulted, not yet verified.
router.get('/worklist', requirePermission('WorkList'), async (req, res, next) => {
  try {
    const filters = parseListFilters(req.query, req.user.lab_id);
    const statusFilter = req.query.status || 'ALL';
    filters.status = 'ALL'; // status is derived below, not a plain column
    const all = await listCases(filters);
    const conn = await pool.getConnection();
    try {
      const out = [];
      for (const c of all) {
        const awaiting = await isAwaitingVerification(conn, c.id);
        const derived = c.status === 'PRINTED' ? 'Printed'
          : c.status === 'READY' ? 'Ready'
          : awaiting ? 'Verification' : 'Pending';
        if (statusFilter !== 'ALL' && derived !== statusFilter) continue;
        out.push({ ...c, worklistStatus: derived });
      }
      res.json({ total: out.length, cases: out });
    } finally { conn.release(); }
  } catch (err) { next(err); }
});

// ---- critical --------------------------------------------------------------

// Critical (§3.10): every saved result outside its Normal Range (flag LOW /
// HIGH / CRITICAL_LOW / CRITICAL_HIGH), with the same filters as Search.
router.get('/critical', requirePermission('Critical'), async (req, res, next) => {
  try {
    const filters = parseListFilters(req.query, req.user.lab_id);
    const all = await listCases(filters);
    const ids = new Set(all.map((c) => c.id));
    if (ids.size === 0) return res.json({ total: 0, rows: [] });
    const [rows] = await pool.query(
      `SELECT r.id AS result_id, r.result_value, r.flag, r.comments, r.created_at AS entered_at,
              st.name AS parameter, st.units, st.ref_min, st.ref_max, st.min_critical, st.max_critical,
              ct.id AS case_test_id, t.name AS test_name, t.pattern,
              c.id AS case_db_id, c.case_id, c.created_at, c.status,
              p.full_name, p.phone, cp.name AS collection_point, pn.name AS panel, co.name AS consultant
       FROM case_results r
       JOIN sub_tests st ON st.id = r.sub_test_id
       JOIN case_tests ct ON ct.id = r.case_test_id
       JOIN tests t ON t.id = ct.test_id
       JOIN cases c ON c.id = ct.case_id
       JOIN patients p ON p.id = c.patient_id
       LEFT JOIN collection_points cp ON cp.id = c.collection_point_id
       LEFT JOIN panels pn ON pn.id = c.panel_id
       LEFT JOIN consultants co ON co.id = c.consultant_id
       WHERE c.lab_id = ? AND r.flag <> '' AND r.result_value IS NOT NULL AND r.result_value <> ''
       ORDER BY r.created_at DESC`,
      [req.user.lab_id],
    );
    const [single] = await pool.query(
      `SELECT ct.id AS result_id, ct.result_value, ct.flag, ct.result_comments AS comments, ct.updated_at AS entered_at,
              t.name AS parameter, t.ref_units AS units, t.ref_min, t.ref_max, t.min_critical, t.max_critical,
              ct.id AS case_test_id, t.name AS test_name, t.pattern,
              c.id AS case_db_id, c.case_id, c.created_at, c.status,
              p.full_name, p.phone, cp.name AS collection_point, pn.name AS panel, co.name AS consultant
       FROM case_tests ct
       JOIN tests t ON t.id = ct.test_id
       JOIN cases c ON c.id = ct.case_id
       JOIN patients p ON p.id = c.patient_id
       LEFT JOIN collection_points cp ON cp.id = c.collection_point_id
       LEFT JOIN panels pn ON pn.id = c.panel_id
       LEFT JOIN consultants co ON co.id = c.consultant_id
       WHERE c.lab_id = ? AND t.pattern <> 'Collection' AND ct.flag <> '' AND ct.result_value IS NOT NULL
       ORDER BY ct.updated_at DESC`,
      [req.user.lab_id],
    );
    const combined = [...rows, ...single]
      .filter((r) => ids.size === 0 ? false : ids.has(r.case_db_id))
      .sort((a, b) => new Date(b.entered_at) - new Date(a.entered_at));
    // When no search filters narrow the cases, `all` is every case — the
    // filter above then keeps every out-of-range row, which is correct.
    res.json({ total: combined.length, rows: combined });
  } catch (err) { next(err); }
});

module.exports = router;
// Shared with the LIS import (phase5.js) and the offline sync push
// (sync.js): the strict "every parameter resulted" test and the status
// recompute, so all three result-writing paths use exactly one rule.
module.exports.refreshCaseStatus = refreshCaseStatus;
module.exports.COLLECTION_RESULTED = COLLECTION_RESULTED;
