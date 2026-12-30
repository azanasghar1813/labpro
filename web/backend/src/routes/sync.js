// Phase 4 — offline sync endpoints (outbox pattern).
//
//   POST /api/v2/sync/push  { records: [{entity, entity_id, operation, payload}] }
//   GET  /api/v2/sync/pull?since=<ISO timestamp>
//
// CONFLICT RULE (documented): lab-local case/patient records sync UP —
// the server upserts them by natural key (patients by MRN, cases by
// case_id) and returns the local-id -> server-id mapping. Reference data
// (tests, prices, panels) syncs DOWN from the server and is read-only
// locally while offline. If the same record changed on both sides, the
// SERVER WINS: the push record is skipped and the conflict is written to
// sync_log for the lab to review. Push is idempotent: re-sending the same
// records upserts the same rows again.
//
// Phase 6 KEY-COLLISION RULE (the natural keys are per-database sequences:
// MRN and case_id can collide between two different people/cases that
// merely share a counter value). Same key but a DIFFERENT entity — a
// different patient name+phone for an MRN, a different patient MRN for a
// case_id — is a key collision, not an update: the server row is kept,
// the push returns conflict-server-wins, the collision is logged, and
// the record's children are held (never resolved to the wrong server row).
// The lab re-keys the local record (new MRN / new case_id) to sync it.
//
// The sync engine (offline-pc-app/offline/sync.js) sends records in
// outbox order (patients before their cases, cases before their tests,
// results and payments) and the full row snapshot in `payload`.
const express = require('express');
const { pool } = require('../db');
const { authenticate, loadPermissions, requireAnyPermission } = require('../middleware/auth');
// Coordinator fix 2026-11-29: a synced result must advance the cloud case
// status exactly like a locally entered one — without this, a fully
// resulted case synced from offline stayed PENDING on the cloud forever.
const { refreshCaseStatus } = require('./clinical');

const router = express.Router();
router.use(authenticate, loadPermissions);

const SYNC_ENTITIES = ['patients', 'cases', 'case_tests', 'case_results', 'case_payments'];
const SYNC_PERMS = ['Reception', 'Search', 'Result Entry'];

function bad(res, message) { return res.status(400).json({ error: 'Bad Request', message }); }
function ts(v) { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; }

// Server-wins check: true when the server row is newer than the payload
// (or when payload carries no timestamp).
function serverWins(serverUpdatedAt, payloadUpdatedAt) {
  const s = ts(serverUpdatedAt);
  const p = ts(payloadUpdatedAt);
  if (!s) return false;
  if (!p) return true;
  return s.getTime() > p.getTime();
}

// MySQL DATETIME accepts 'YYYY-MM-DD HH:MM:SS', not the ISO strings
// ('2026-11-29T10:12:59.000Z') that JSON round-trips produce. Normalise
// any datetime a payload carries before it reaches an INSERT/UPDATE.
function mysqlDatetime(v) {
  const d = ts(v);
  if (!d) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

async function logSync(conn, labId, direction, entity, entityId, status, message) {
  await conn.query(
    'INSERT INTO sync_log (lab_id,direction, entity, entity_id, status, message) VALUES (?,?,?,?,?,?)',
    [labId,direction, entity, entityId, status, message || null],
  );
}

// --- push handlers (one per entity; each returns {serverId, status, message}) ---

async function pushPatient(conn, labId, p) {
  if (!p.mrn || !p.full_name) throw new Error('Patient payload needs mrn and full_name.');
  const [[existing]] = await conn.query('SELECT id, updated_at, full_name, phone FROM patients WHERE mrn = ?', [p.mrn]);
  if (existing && serverWins(existing.updated_at, p.updated_at)) {
    await logSync(conn, labId, 'push', 'patients', existing.id, 'conflict-server-wins', `Patient MRN ${p.mrn} was changed on the server more recently; server version kept.`);
    return { serverId: existing.id, status: 'conflict-server-wins', message: 'Server version kept (changed more recently).' };
  }
  // Phase 6 KEY-COLLISION GUARD: MRN is a per-database sequence, so an
  // offline patient can share an MRN with a DIFFERENT server patient.
  // Same MRN but a different name AND a different phone is a different
  // person — never overwrite them; keep the server row and flag the
  // collision so the lab can re-key the local record. (Either field
  // matching still counts as the same patient with updated details.)
  if (existing && String(existing.full_name || '') !== String(p.full_name || '')
    && String(existing.phone || '') !== String(p.phone || '')) {
    await logSync(conn, labId, 'push', 'patients', existing.id, 'conflict-server-wins',
      `KEY COLLISION: local patient "${p.full_name}" (${p.phone || 'no phone'}) shares MRN ${p.mrn} with server patient "${existing.full_name}" (${existing.phone || 'no phone'}). Server version kept; re-key the local patient (new MRN) to sync it.`);
    return { serverId: existing.id, status: 'conflict-server-wins', message: `Key collision on MRN ${p.mrn}: server patient "${existing.full_name}" kept; re-key the local patient to sync it.` };
  }
  const fields = {
    mrn: p.mrn, patient_number: p.patient_number || p.mrn, full_name: p.full_name,
    phone: p.phone || null, whatsapp_no: p.whatsapp_no || null,
    age: p.age ?? null, age_unit: p.age_unit || 'Y', gender: p.gender || null,
    cnic: p.cnic || null, email: p.email || null, address: p.address || null,
    passport: p.passport || null, flight: p.flight || null, ward: p.ward || 'OUTDOOR',
  };
  if (existing) {
    const [[otherLab]] = await conn.query(
      'SELECT 1 AS hit FROM cases WHERE patient_id = ? AND lab_id <> ? LIMIT 1',
      [existing.id, labId],
    );
    if (otherLab) {
      await logSync(conn, labId, 'push', 'patients', existing.id, 'conflict-server-wins',
        `KEY COLLISION: MRN ${p.mrn} belongs to another lab's patient. Server version kept; re-key the local patient (new MRN) to sync it.`);
      return { serverId: existing.id, status: 'conflict-server-wins', message: `Key collision on MRN ${p.mrn}: belongs to another lab; re-key the local patient to sync it.` };
    }
    await conn.query('UPDATE patients SET ? WHERE id = ?', [fields, existing.id]);
    return { serverId: existing.id, status: 'applied', message: 'Patient updated.' };
  }
  const [ins] = await conn.query('INSERT INTO patients SET ?', { ...fields, password_hash: null });
  return { serverId: ins.insertId, status: 'applied', message: 'Patient created.' };
}

async function pushCase(conn, labId, c, idMap) {
  if (!c.case_id) throw new Error('Case payload needs case_id.');
  // Resolve the patient: mapping from an earlier record in this batch,
  // else the MRN carried in the payload, else an existing server patient.
  let patientId = null;
  if (c.patient_local_id && idMap.patients && idMap.patients[c.patient_local_id]) {
    patientId = idMap.patients[c.patient_local_id];
  } else if (c.patient_mrn) {
    const [[pr]] = await conn.query('SELECT id FROM patients WHERE mrn = ?', [c.patient_mrn]);
    patientId = pr ? pr.id : null;
  }
  if (!patientId) throw new Error(`Case ${c.case_id}: patient not found on the server (sync the patient first).`);
  const [[existing]] = await conn.query(
    `SELECT c.id,c.is_verified,c.status,c.updated_at, p.mrn AS patient_mrn FROM cases c
     JOIN patients p ON p.id = c.patient_id WHERE c.case_id = ? AND c.lab_id = ?`, [c.case_id, labId]);
  if (existing && (existing.is_verified || existing.status==='CANCELLED')) {
    await logSync(conn,labId,'push','cases',existing.id,'conflict-server-wins','Closed case protected.');
    return {serverId:existing.id,status:'conflict-server-wins',message:'Closed case protected.'};
  }
  if (existing && serverWins(existing.updated_at, c.updated_at)) {
    await logSync(conn, labId, 'push', 'cases', existing.id, 'conflict-server-wins', `Case ${c.case_id} was changed on the server more recently; server version kept.`);
    return { serverId: existing.id, status: 'conflict-server-wins', message: 'Server version kept (changed more recently).' };
  }
  // Phase 6 KEY-COLLISION GUARD: case_id is a per-database date sequence,
  // so an offline case can share a case_id with a DIFFERENT server case.
  // Same case_id but a different patient (MRN) is a different case —
  // never overwrite it; keep the server case and flag the collision so
  // the lab can re-key the local case (new case_id) to sync it.
  if (existing && c.patient_mrn && String(existing.patient_mrn || '') !== String(c.patient_mrn || '')) {
    await logSync(conn, labId, 'push', 'cases', existing.id, 'conflict-server-wins',
      `KEY COLLISION: local case ${c.case_id} belongs to patient MRN ${c.patient_mrn} but the server case ${c.case_id} belongs to patient MRN ${existing.patient_mrn}. Server version kept; re-key the local case (new case_id) to sync it.`);
    return { serverId: existing.id, status: 'conflict-server-wins', message: `Key collision on case ${c.case_id}: server case (patient MRN ${existing.patient_mrn}) kept; re-key the local case to sync it.` };
  }
  const fields = {
    visit_patient:c.visit_patient && typeof c.visit_patient==='object' ? JSON.stringify(c.visit_patient) : c.visit_patient || null,
    booking_key:c.booking_key || null, specimen:c.specimen || 'Taken in Lab',
    case_id: c.case_id, patient_id: patientId, lab_id: labId,
    collection_point_id: c.collection_point_id || null, panel_id: c.panel_id || null,
    consultant_id: c.consultant_id || null, booked_by: null, due_at: mysqlDatetime(c.due_at),
    status: c.status==='CANCELLED' ? 'CANCELLED' : 'PENDING', total: c.total ?? 0, discount_percent: c.discount_percent ?? 0,
    discount_amount: c.discount_amount ?? 0, discount_reason: c.discount_reason || null,
    net: c.net ?? 0, paid: c.paid ?? 0, due_paid: c.due_paid ?? 0, balance: c.balance ?? 0,
    home_sample_collection: c.home_sample_collection ? 1 : 0,
    home_sample_address: c.home_sample_address || null, remarks: c.remarks || null,
    send_slip_on_whatsapp: c.send_slip_on_whatsapp ? 1 : 0,
    print_lab_copy: c.print_lab_copy ? 1 : 0,
    is_printed: c.is_printed ? 1 : 0, is_verified: 0,
    ref_by: c.ref_by || null, signature_id: c.signature_id || null,
  };
  if (existing) {
    const { case_id: _cid, ...updatable } = fields;
    await conn.query('UPDATE cases SET ? WHERE id = ?', [updatable, existing.id]);
    return { serverId: existing.id, status: 'applied', message: 'Case updated.' };
  }
  const [ins] = await conn.query('INSERT INTO cases SET ?', fields);
  return { serverId: ins.insertId, status: 'applied', message: 'Case created.' };
}

async function pushCaseTest(conn, labId, t, idMap) {
  const serverCaseId = (t.case_local_id && idMap.cases && idMap.cases[t.case_local_id])
    || (t.case_id_string ? (await conn.query('SELECT id FROM cases WHERE case_id = ? AND lab_id = ?', [t.case_id_string, labId]))[0][0]?.id : null);
  if (!serverCaseId) throw new Error('Case test payload needs a case the server knows (sync the case first).');
  // Phase 6: verify the resolved server case belongs to this payload's
  // patient — the case_id_string fallback can otherwise land a test on a
  // different server case that merely shares the date-sequence case_id.
  if (t.patient_mrn) {
    const [[chk]] = await conn.query(
      'SELECT p.mrn FROM cases c JOIN patients p ON p.id = c.patient_id WHERE c.id = ?', [serverCaseId]);
    if (chk && String(chk.mrn || '') !== String(t.patient_mrn || '')) {
      await logSync(conn, labId, 'push', 'case_tests', serverCaseId, 'conflict-server-wins',
        `KEY COLLISION: test payload belongs to patient MRN ${t.patient_mrn} but server case ${t.case_id_string} belongs to patient MRN ${chk.mrn}. Server version kept.`);
      return { serverId: serverCaseId, status: 'conflict-server-wins', message: `Key collision: server case ${t.case_id_string} belongs to a different patient; test not applied.` };
    }
  }
  const [[parent]]=await conn.query('SELECT status,is_verified FROM cases WHERE id=? AND lab_id=? FOR UPDATE',[serverCaseId,labId]);
  if (!parent || parent.is_verified || parent.status!=='PENDING') throw new Error('Closed case protected from test updates.');
  if (t.result_value != null && t.sample_state!=='RECEIVED') throw new Error('Sample not received.');
  if (!t.test_id) throw new Error('Case test payload needs test_id.');
  const [[existing]] = await conn.query(
    'SELECT id, updated_at FROM case_tests WHERE case_id = ? AND test_id = ?', [serverCaseId, t.test_id]);
  if (existing && serverWins(existing.updated_at, t.updated_at)) {
    await logSync(conn, labId, 'push', 'case_tests', existing.id, 'conflict-server-wins', 'Case test was changed on the server more recently; server version kept.');
    return { serverId: existing.id, status: 'conflict-server-wins', message: 'Server version kept (changed more recently).' };
  }
  const fields = {
    case_id: serverCaseId, test_id: t.test_id, charges: t.charges ?? 0, discount: t.discount ?? 0,
    due_at:mysqlDatetime(t.due_at),package_id:t.package_id || null,
    net: t.net ?? 0, is_urgent: t.is_urgent ? 1 : 0, is_collected: t.is_collected ? 1 : 0,
    sample_state: t.sample_state || (t.is_collected ? 'COLLECTED' : 'WAITING'),
      sample_events: t.sample_events && typeof t.sample_events==='object' ? JSON.stringify(t.sample_events) : t.sample_events || null,
      status: t.status || 'PENDING', outsource_lab_id: t.outsource_lab_id || null,
    result_value: t.result_value ?? null, flag: t.flag || '', result_comments: t.result_comments || null,
  };
  if (existing) {
    await conn.query('UPDATE case_tests SET ? WHERE id = ?', [fields, existing.id]);
    return { serverId: existing.id, status: 'applied', message: 'Case test updated.' };
  }
  const [ins] = await conn.query('INSERT INTO case_tests SET ?', fields);
  return { serverId: ins.insertId, status: 'applied', message: 'Case test created.' };
}

async function pushCaseResult(conn, labId, r, idMap) {
  const serverCaseTestId = (r.case_test_local_id && idMap.case_tests && idMap.case_tests[r.case_test_local_id])
    || (r.case_id_string && r.test_id
      ? (await conn.query(
        'SELECT ct.id FROM case_tests ct JOIN cases c ON c.id = ct.case_id WHERE c.case_id = ? AND c.lab_id = ? AND ct.test_id = ?',
        [r.case_id_string, labId, r.test_id]))[0][0]?.id : null);
  if (serverCaseTestId) {
    const [[valid]]=await conn.query(
      "SELECT c.id FROM cases c JOIN case_tests ct ON ct.case_id=c.id JOIN sub_tests st ON st.test_id=ct.test_id WHERE c.lab_id=? AND ct.id=? AND st.id=? AND ct.sample_state='RECEIVED' AND c.status='PENDING' AND c.is_verified=0 FOR UPDATE",
      [labId,serverCaseTestId,r.sub_test_id]);
    if (!valid || !String(r.result_value ?? '').trim()) throw new Error('Result requires an open order, received sample and matching parameter.');
  }
  if (!serverCaseTestId) throw new Error('Result payload needs a case test the server knows (sync the case test first).');
  // Phase 6: same key-collision guard as pushCaseTest (see above).
  if (r.patient_mrn) {
    const [[chk]] = await conn.query(
      `SELECT p.mrn FROM case_tests ct JOIN cases c ON c.id = ct.case_id
       JOIN patients p ON p.id = c.patient_id WHERE ct.id = ?`, [serverCaseTestId]);
    if (chk && String(chk.mrn || '') !== String(r.patient_mrn || '')) {
      await logSync(conn, labId, 'push', 'case_results', serverCaseTestId, 'conflict-server-wins',
        `KEY COLLISION: result payload belongs to patient MRN ${r.patient_mrn} but the server case test belongs to patient MRN ${chk.mrn}. Server version kept.`);
      return { serverId: serverCaseTestId, status: 'conflict-server-wins', message: 'Key collision: server case test belongs to a different patient; result not applied.' };
    }
  }
  if (!r.sub_test_id) throw new Error('Result payload needs sub_test_id.');
  const [[existing]] = await conn.query(
    'SELECT id, updated_at FROM case_results WHERE case_test_id = ? AND sub_test_id = ?',
    [serverCaseTestId, r.sub_test_id]);
  if (existing && serverWins(existing.updated_at, r.updated_at)) {
    await logSync(conn, labId, 'push', 'case_results', existing.id, 'conflict-server-wins', 'Result was changed on the server more recently; server version kept.');
    return { serverId: existing.id, status: 'conflict-server-wins', message: 'Server version kept (changed more recently).' };
  }
  const fields = {
    case_test_id: serverCaseTestId, sub_test_id: r.sub_test_id,
    result_value: r.result_value ?? null, flag: r.flag || '',
    comments: r.comments || null, entered_by: null, verified_by: null,
  };
  if (existing) {
    await conn.query('UPDATE case_results SET ? WHERE id = ?', [fields, existing.id]);
    return { serverId: existing.id, status: 'applied', message: 'Result updated.' };
  }
  const [ins] = await conn.query('INSERT INTO case_results SET ?', fields);
  return { serverId: ins.insertId, status: 'applied', message: 'Result created.' };
}

async function pushCasePayment(conn, labId, p, idMap) {
  const serverCaseId = (p.case_local_id && idMap.cases && idMap.cases[p.case_local_id])
    || (p.case_id_string ? (await conn.query('SELECT id FROM cases WHERE case_id = ? AND lab_id = ?', [p.case_id_string, labId]))[0][0]?.id : null);
  if (!serverCaseId) throw new Error('Payment payload needs a case the server knows (sync the case first).');
  // Phase 6: same key-collision guard as pushCaseTest (see above).
  if (p.patient_mrn) {
    const [[chk]] = await conn.query(
      'SELECT p.mrn FROM cases c JOIN patients p ON p.id = c.patient_id WHERE c.id = ?', [serverCaseId]);
    if (chk && String(chk.mrn || '') !== String(p.patient_mrn || '')) {
      await logSync(conn, labId, 'push', 'case_payments', serverCaseId, 'conflict-server-wins',
        `KEY COLLISION: payment payload belongs to patient MRN ${p.patient_mrn} but server case ${p.case_id_string} belongs to patient MRN ${chk.mrn}. Server version kept.`);
      return { serverId: serverCaseId, status: 'conflict-server-wins', message: `Key collision: server case ${p.case_id_string} belongs to a different patient; payment not applied.` };
    }
  }
  // Payments are append-only: the same payment re-sent (retry) must not
  // double-post. Match on case + mode + amount + due-flag + timestamp.
  const createdAt = mysqlDatetime(p.created_at);
  const [[existing]] = createdAt
    ? await conn.query(
      `SELECT id FROM case_payments WHERE case_id = ? AND payment_mode = ? AND amount = ?
       AND is_due_payment = ? AND created_at = ?`,
      [serverCaseId, p.payment_mode || 'Cash', p.amount ?? 0, p.is_due_payment ? 1 : 0, createdAt],
    )
    : await conn.query(
      `SELECT id FROM case_payments WHERE case_id = ? AND payment_mode = ? AND amount = ?
       AND is_due_payment = ? ORDER BY id DESC LIMIT 1`,
      [serverCaseId, p.payment_mode || 'Cash', p.amount ?? 0, p.is_due_payment ? 1 : 0],
    );
  if (existing) return { serverId: existing.id, status: 'applied', message: 'Payment already recorded (retry).' };
  const [ins] = await conn.query(
    'INSERT INTO case_payments (case_id, payment_mode, amount, is_due_payment, received_by, created_at) VALUES (?,?,?,?,?,?)',
    [serverCaseId, p.payment_mode || 'Cash', p.amount ?? 0, p.is_due_payment ? 1 : 0, null, createdAt || new Date()],
  );
  // Recompute case paid / due_paid / balance totals after applying payment.
  const [[sums]] = await conn.query(
    `SELECT
       COALESCE(SUM(CASE WHEN is_due_payment = 0 THEN amount ELSE 0 END), 0) AS paid_sum,
       COALESCE(SUM(CASE WHEN is_due_payment = 1 THEN amount ELSE 0 END), 0) AS due_sum
     FROM case_payments WHERE case_id = ?`,
    [serverCaseId],
  );
  const [[cRow]] = await conn.query('SELECT net FROM cases WHERE id = ?', [serverCaseId]);
  if (cRow) {
    const paidSum = Number(sums?.paid_sum || 0);
    const dueSum = Number(sums?.due_sum || 0);
    const balance = Math.max(0, Number(cRow.net || 0) - paidSum - dueSum);
    await conn.query('UPDATE cases SET paid = ?, due_paid = ?, balance = ? WHERE id = ?', [paidSum, dueSum, balance, serverCaseId]);
  }
  return { serverId: ins.insertId, status: 'applied', message: 'Payment recorded.' };
}

// POST /sync/push — apply outbox records in order. Body:
// { records: [{entity, entity_id, operation, payload}] }.
// Response: { results: [{entity, entity_id, serverId, status, message}],
//             idMap: {patients:{local:server}, cases:{...}, ...} }
router.post('/sync/push', requireAnyPermission(...SYNC_PERMS), async (req, res, next) => {
  const labId = req.user.lab_id;
  const records = req.body && req.body.records;
  if (!Array.isArray(records) || records.length === 0) return bad(res, 'records must be a non-empty array.');
  if (records.length > 500) return bad(res, 'Push at most 500 records per call.');
  const conn = await pool.getConnection();
  const results = [];
  const idMap = { patients: {}, cases: {}, case_tests: {}, case_results: {}, case_payments: {} };
  // Phase 6: parents that did NOT apply in this batch (conflict/error).
  // Their children must never resolve to a server row through the
  // fallback lookups — a child of a conflicted parent gets a conflict
  // result of its own, so it can never land on the wrong server case.
  const failedParents = new Set();
  const parentOf = (entity, payload) => {
    if (entity === 'cases' && payload.patient_local_id) return `patients:${payload.patient_local_id}`;
    if (entity === 'case_tests' && payload.case_local_id) return `cases:${payload.case_local_id}`;
    if (entity === 'case_results' && payload.case_test_local_id) return `case_tests:${payload.case_test_local_id}`;
    if (entity === 'case_payments' && payload.case_local_id) return `cases:${payload.case_local_id}`;
    return null;
  };
  try {
    await conn.beginTransaction();
    for (const rec of records) {
      const entity = rec.entity;
      const payload = rec.payload || {};
      try {
        if (rec.operation==='DELETE') throw new Error('Deletion held for review. Original clinical records must be retained.');
        if (!SYNC_ENTITIES.includes(entity)) throw new Error(`Unknown entity: ${entity}`);
        // Attach the local ids FIRST so parentOf() / failedParents can resolve
        // child -> parent links before any natural-key fallback runs (LA-B3).
        payload._local_id = rec.entity_id;
        if (entity === 'cases') payload.patient_local_id = payload.patient_id;
        if (entity === 'case_tests') payload.case_local_id = payload.case_id;
        if (entity === 'case_results') payload.case_test_local_id = payload.case_test_id;
        if (entity === 'case_payments') payload.case_local_id = payload.case_id;
        const parent = parentOf(entity, payload);
        if (parent && failedParents.has(parent)) {
          await logSync(conn, labId, 'push', entity, rec.entity_id || 0, 'conflict-server-wins',
            `Parent ${parent} did not sync (key collision); this record was held, not applied to any server row. Re-key the parent locally to sync it.`);
          results.push({ entity, entity_id: rec.entity_id, serverId: null, status: 'conflict-server-wins', message: `Parent ${parent} did not sync (key collision); record held, not applied.` });
          failedParents.add(`${entity}:${rec.entity_id}`);
          continue;
        }
        let out;
        if (entity === 'patients') out = await pushPatient(conn, req.user.lab_id, payload);
        else if (entity === 'cases') out = await pushCase(conn, req.user.lab_id, payload, idMap);
        else if (entity === 'case_tests') out = await pushCaseTest(conn, req.user.lab_id, payload, idMap);
        else if (entity === 'case_results') out = await pushCaseResult(conn, req.user.lab_id, payload, idMap);
        else out = await pushCasePayment(conn, req.user.lab_id, payload, idMap);
        // Phase 6: only APPLIED rows enter the id map. A conflicted or
        // errored row must never resolve its children to a server row.
        if (out.status === 'applied') idMap[entity][rec.entity_id] = out.serverId;
        else failedParents.add(`${entity}:${rec.entity_id}`);
        // Coordinator fix 2026-11-29: an applied result advances the cloud
        // case status (PENDING -> READY) exactly as a local result save
        // does — otherwise offline-entered results never become READY here.
        if (entity === 'case_results' && out.status === 'applied') {
          const [[cr]] = await conn.query(
            'SELECT ct.case_id FROM case_results r JOIN case_tests ct ON ct.id = r.case_test_id WHERE r.id = ?',
            [out.serverId],
          );
          if (cr) await conn.query('UPDATE cases SET result_revision=result_revision+1 WHERE id=?',[cr.case_id]);
          if (cr) await refreshCaseStatus(conn, cr.case_id, req.user.lab_id, { skipOutbox: true });
        } else if (entity === 'case_tests' && out.status === 'applied') {
          const [[ct]] = await conn.query(
            'SELECT case_id FROM case_tests WHERE id = ? AND result_value IS NOT NULL',
            [out.serverId],
          );
          if (ct) await conn.query('UPDATE cases SET result_revision=result_revision+1 WHERE id=?',[ct.case_id]);
          if (ct) await refreshCaseStatus(conn, ct.case_id, req.user.lab_id, { skipOutbox: true });
        }
        // Conflicts are already logged by the handler with the specific
        // reason — do not log them twice.
        if (out.status !== 'conflict-server-wins') {
          await logSync(conn, labId, 'push', entity, out.serverId, out.status, out.message);
        }
        results.push({ entity, entity_id: rec.entity_id, serverId: out.serverId, status: out.status, message: out.message });
      } catch (err) {
        await logSync(conn, labId, 'push', entity || 'unknown', rec.entity_id || 0, 'error', err.message);
        results.push({ entity, entity_id: rec.entity_id, serverId: null, status: 'error', message: err.message });
        failedParents.add(`${entity}:${rec.entity_id}`);
      }
    }
    await conn.commit();
    res.json({ results, idMap });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally {
    conn.release();
  }
});

// GET /sync/pull?since=<ISO timestamp> — two-way pull: reference data +
// clinical updates (patients, cases, case_tests, case_results, case_payments)
// changed since `since` (or recent 30 days on initial pull) so offline PCs
// stay up to date with cloud & mobile work.
router.get('/sync/pull', requireAnyPermission(...SYNC_PERMS), async (req, res, next) => {
  try {
    let since = null;
    if (req.query.since !== undefined && String(req.query.since).trim() !== '') {
      since = ts(req.query.since);
      if (!since) return bad(res, 'since must be a valid ISO timestamp.');
    }
    // Watermark before reading, with overlap for transactions committing during pull.
    const cutoff = new Date(Date.now()-60000).toISOString();
    const sinceMysql = since ? mysqlDatetime(since) : null;
    const [tests] = await pool.query(
      `SELECT t.*, d.name AS department_name FROM tests t
       LEFT JOIN departments d ON d.id = t.department_id ORDER BY t.id`);
    const [subTests] = await pool.query('SELECT * FROM sub_tests ORDER BY test_id, display_number');
    const [panels] = await pool.query('SELECT * FROM panels WHERE lab_id = ? ORDER BY id', [req.user.lab_id]);
    const [panelRates] = await pool.query(
      `SELECT r.* FROM panel_test_rates r JOIN panels p ON p.id = r.panel_id WHERE p.lab_id = ?`, [req.user.lab_id]);
    const [collectionPoints] = await pool.query('SELECT * FROM collection_points WHERE lab_id = ? ORDER BY id', [req.user.lab_id]);
    const [consultants] = await pool.query('SELECT * FROM consultants WHERE lab_id = ? ORDER BY id', [req.user.lab_id]);
    const [[lab]] = await pool.query('SELECT * FROM labs WHERE id = ?', [req.user.lab_id]);
    const [conflicts] = await pool.query(
      `SELECT * FROM sync_log WHERE lab_id=? AND direction = 'push' AND status = 'conflict-server-wins' ORDER BY created_at DESC LIMIT 50`,[req.user.lab_id]);

    // Clinical delta for two-way sync (ordered parent-first, natural keys attached).
    // Scope patients strictly to this lab's cases and never expose password_hash.
    const timeClause = sinceMysql ? '>= ?' : 'IS NOT NULL';
    const timeParam = sinceMysql ? [sinceMysql] : [];
    const [patients] = await pool.query(
      `SELECT p.id, p.mrn, p.patient_number, p.full_name, p.phone, p.whatsapp_no,
              p.age, p.age_unit, p.gender, p.cnic, p.email, p.address,
              p.passport, p.flight, p.ward, p.created_at, p.updated_at
       FROM patients p
       WHERE p.id IN (SELECT DISTINCT patient_id FROM cases WHERE lab_id = ?)
         AND p.updated_at ${timeClause}
       ORDER BY p.id`,
      [req.user.lab_id, ...timeParam],
    );
    const [cases] = await pool.query(
      `SELECT c.*, p.mrn AS patient_mrn
       FROM cases c JOIN patients p ON p.id = c.patient_id
       WHERE c.lab_id = ? AND c.updated_at ${timeClause}
       ORDER BY c.id`,
      [req.user.lab_id, ...timeParam],
    );
    const [caseTests] = await pool.query(
      `SELECT ct.*, c.case_id AS case_id_string
       FROM case_tests ct JOIN cases c ON c.id = ct.case_id
       WHERE c.lab_id = ? AND ct.updated_at ${timeClause}
       ORDER BY ct.id`,
      [req.user.lab_id, ...timeParam],
    );
    const [caseResults] = await pool.query(
      `SELECT cr.*, ct.test_id, c.case_id AS case_id_string
       FROM case_results cr
       JOIN case_tests ct ON ct.id = cr.case_test_id
       JOIN cases c ON c.id = ct.case_id
       WHERE c.lab_id = ? AND cr.updated_at ${timeClause}
       ORDER BY cr.id`,
      [req.user.lab_id, ...timeParam],
    );
    const [casePayments] = await pool.query(
      `SELECT cp.*, c.case_id AS case_id_string
       FROM case_payments cp JOIN cases c ON c.id = cp.case_id
       WHERE c.lab_id = ? AND cp.created_at ${timeClause}
       ORDER BY cp.id`,
      [req.user.lab_id, ...timeParam],
    );

    res.json({
      serverTime: cutoff,
      since: since ? since.toISOString() : null,
      reference: { tests, subTests, panels, panelRates, collectionPoints, consultants, lab },
      clinical: { patients, cases, caseTests, caseResults, casePayments },
      conflicts,
    });
  } catch (err) { next(err); }
});

// GET /sync/status — pending outbox count + recent sync_log rows.
router.get('/sync/status', requireAnyPermission(...SYNC_PERMS), async (req, res, next) => {
  try {
    const [[pending]] = await pool.query(`SELECT COUNT(*) AS n FROM sync_outbox o
      WHERE synced_at IS NULL AND EXISTS (SELECT 1 FROM cases c WHERE c.lab_id=? AND (
        (o.entity='cases' AND c.id=o.entity_id) OR (o.entity='patients' AND c.patient_id=o.entity_id)
        OR (o.entity='case_tests' AND EXISTS (SELECT 1 FROM case_tests ct WHERE ct.id=o.entity_id AND ct.case_id=c.id))
        OR (o.entity='case_results' AND EXISTS (SELECT 1 FROM case_results cr JOIN case_tests ct ON ct.id=cr.case_test_id WHERE cr.id=o.entity_id AND ct.case_id=c.id))
        OR (o.entity='case_payments' AND EXISTS (SELECT 1 FROM case_payments cp WHERE cp.id=o.entity_id AND cp.case_id=c.id))
      ))`,[req.user.lab_id]);
    const [logs] = await pool.query('SELECT * FROM sync_log WHERE lab_id=? ORDER BY created_at DESC, id DESC LIMIT 30',[req.user.lab_id]);
    res.json({ pendingOutbox: Number(pending?.n || 0), recentLogs: logs });
  } catch (err) { next(err); }
});

module.exports = router;
