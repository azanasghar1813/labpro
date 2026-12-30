// TayyahLab Pro offline sync engine (outbox pattern).
//
// The lab PC runs the SAME stack locally (local MariaDB/MySQL + the
// backend API + the built frontend) with NO internet. Every local write
// is recorded in the local `sync_outbox` table by app-level writeOutbox()
// helpers (migration 004_phase4). When internet returns, this engine:
//
//   1. reads unsynced outbox rows in order,
//   2. re-reads the full row for each one from the local DB,
//   3. POSTs them to the cloud API (POST /api/v2/sync/push),
//   4. marks applied/conflict rows synced (errors stay queued for retry),
//   5. GETs reference data down (GET /api/v2/sync/pull) and upserts it
//      locally.
//
// CONFLICT RULE: lab-local case/patient records sync up (server upserts
// by natural key and returns the id mapping); reference data syncs DOWN
// and is read-only locally while offline; if the same record changed on
// both sides, the SERVER WINS and the conflict is written to sync_log
// for the lab to review.
//
// Usage:
//   CLOUD_API_URL=http://localhost:4002 SYNC_USER="admin" \
//   SYNC_PASSWORD=admin node sync.js
// Credentials come from the environment only — never commit them.
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const mysql = require('mysql2/promise');

const LOCAL_DB = {
  host: process.env.LOCAL_DB_HOST || '127.0.0.1',
  port: parseInt(process.env.LOCAL_DB_PORT || '3306', 10),
  user: process.env.LOCAL_DB_USER || 'lims_app',
  password: process.env.LOCAL_DB_PASSWORD || 'lims_app_dev_pw',
  database: process.env.LOCAL_DB_NAME || 'lims_local',
};
const CLOUD_API_URL = (process.env.CLOUD_API_URL || 'http://localhost:4002').replace(/\/$/, '');
const SYNC_USER = process.env.SYNC_USER || 'admin';
const SYNC_PASSWORD = process.env.SYNC_PASSWORD || 'admin';
const BATCH_SIZE = parseInt(process.env.SYNC_BATCH_SIZE || '200', 10);

// Full-row reads for one outbox record. Natural keys are attached so the
// cloud can resolve references even though local and cloud ids differ.
// SECURITY (Phase 6): the table name is interpolated into SQL, so it is
// allow-listed — outbox rows are written by DB triggers (migration
// 004_phase4) and only ever carry these five entity names. Anything else
// is rejected rather than queried.
const SYNCABLE_ENTITIES = new Set(['patients', 'cases', 'case_tests', 'case_results', 'case_payments']);
async function readRow(conn, entity, id) {
  if (!SYNCABLE_ENTITIES.has(entity)) throw new Error(`Refusing to sync unknown entity "${entity}"`);
  const [[row]] = await conn.query(`SELECT * FROM ${entity} WHERE id = ?`, [id]);
  if (!row) return null;
  if (entity === 'cases') {
    const [[p]] = await conn.query('SELECT mrn FROM patients WHERE id = ?', [row.patient_id]);
    row.patient_mrn = p ? p.mrn : null;
  }
  if (entity === 'case_tests') {
    const [[c]] = await conn.query(
      `SELECT c.case_id, p.mrn AS patient_mrn FROM cases c
       JOIN patients p ON p.id = c.patient_id WHERE c.id = ?`, [row.case_id]);
    row.case_id_string = c ? c.case_id : null;
    row.patient_mrn = c ? c.patient_mrn : null; // Phase 6 collision guard
  }
  if (entity === 'case_results') {
    const [[ct]] = await conn.query(
      `SELECT ct.test_id, c.case_id, p.mrn AS patient_mrn FROM case_tests ct
       JOIN cases c ON c.id = ct.case_id JOIN patients p ON p.id = c.patient_id WHERE ct.id = ?`,
      [row.case_test_id]);
    if (ct) { row.test_id = ct.test_id; row.case_id_string = ct.case_id; row.patient_mrn = ct.patient_mrn; }
  }
  if (entity === 'case_payments') {
    const [[c]] = await conn.query(
      `SELECT c.case_id, p.mrn AS patient_mrn FROM cases c
       JOIN patients p ON p.id = c.patient_id WHERE c.id = ?`, [row.case_id]);
    row.case_id_string = c ? c.case_id : null;
    row.patient_mrn = c ? c.patient_mrn : null; // Phase 6 collision guard
  }
  return row;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function cloudLogin() {
  const res = await fetchWithTimeout(`${CLOUD_API_URL}/api/v3/Auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userid: SYNC_USER, password: SYNC_PASSWORD, labname: 'Tayyaba Medical Centre & Clinical Laboratory', machineName: 'offline-sync', loginType: 'Lab' }),
  });
  const body = await res.json().catch(() => ({}));
  const token = body.token || body.accessToken || (body.data && body.data.token);
  if (!res.ok || !token) throw new Error(`Cloud login failed (HTTP ${res.status}): ${body.message || 'no token'}`);
  return token;
}

async function pushBatch(token, records) {
  const res = await fetchWithTimeout(`${CLOUD_API_URL}/api/v2/sync/push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ records }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Sync push failed (HTTP ${res.status}): ${body.message || 'unknown error'}`);
  return body;
}

async function pullReference(token, since) {
  const url = `${CLOUD_API_URL}/api/v2/sync/pull${since ? `?since=${encodeURIComponent(since)}` : ''}`;
  const res = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Sync pull failed (HTTP ${res.status}): ${body.message || 'unknown error'}`);
  return body;
}

// Upsert reference rows locally (server wins — reference data is
// read-only locally while offline).
async function applyReference(conn, ref) {
  let counts = {};
  async function upsert(table, rows, cols) {
    if (!rows || rows.length === 0) { counts[table] = 0; return; }
    let n = 0;
    for (const r of rows) {
      const values = cols.map((c) => (r[c] === undefined ? null : r[c]));
      const placeholders = cols.map(() => '?').join(',');
      const updates = cols.filter((c) => c !== 'id').map((c) => `${c} = VALUES(${c})`).join(', ');
      await conn.query(
        `INSERT INTO ${table} (${cols.join(',')}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updates}`,
        values,
      );
      n += 1;
    }
    counts[table] = n;
  }
  await upsert('tests', ref.tests, ['id', 'department_id', 'name', 'short_code', 'report_heading', 'price', 'specimen', 'container', 'pattern', 'due_hours', 'is_active', 'is_special', 'is_semi_special', 'is_out_source', 'result_template', 'description','ref_min','ref_max','ref_min_female','ref_max_female','ref_units','min_critical','max_critical','printable_range']);
  await upsert('sub_tests', ref.subTests, ['id', 'test_id', 'taid', 'name', 'units', 'ref_min', 'ref_max', 'ref_min_female', 'ref_max_female', 'min_critical', 'max_critical','printable_range', 'printable', 'display_number']);
  await upsert('panels', ref.panels, ['id', 'lab_id', 'name', 'contact', 'address', 'email', 'print_rates', 'is_cash_panel', 'is_active']);
  await upsert('panel_test_rates', ref.panelRates, ['id', 'panel_id', 'test_id', 'price', 'is_authorized']);
  await upsert('collection_points', ref.collectionPoints, ['id', 'lab_id', 'name', 'contact', 'address', 'is_active']);
  await upsert('consultants', ref.consultants, ['id', 'lab_id', 'name', 'mobile', 'address', 'share_type', 'share_value', 'is_active']);
  // Lab settings sync down (server wins for reference data).
  if (ref.lab && ref.lab.id) {
    const { id: _id, created_at: _c, updated_at: _u, ...labFields } = ref.lab;
    if (Object.keys(labFields).length > 0) {
      await conn.query('UPDATE labs SET ? WHERE id = ?', [labFields, ref.lab.id]);
      counts.labs = 1;
    }
  }
  return counts;
}

function mysqlDatetime(v) {
  const d = v ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

// Two-way pull: upsert clinical rows from the cloud into the local DB
// by natural key (server wins, never re-queues into sync_outbox).
async function applyClinical(conn, clin) {
  const counts = { patients: 0, cases: 0, caseTests: 0, caseResults: 0, casePayments: 0 };
  if (!clin) return counts;

  for (const p of clin.patients || []) {
    const fields = {
      mrn: p.mrn, patient_number: p.patient_number || p.mrn,
      password_hash: p.password_hash || null, full_name: p.full_name,
      phone: p.phone || null, whatsapp_no: p.whatsapp_no || null,
      age: p.age ?? null, age_unit: p.age_unit || 'Y', gender: p.gender || null,
      cnic: p.cnic || null, email: p.email || null, address: p.address || null,
      passport: p.passport || null, flight: p.flight || null, ward: p.ward || 'OUTDOOR',
    };
    const [[existing]] = await conn.query('SELECT id FROM patients WHERE mrn = ?', [p.mrn]);
    if (existing && !p.password_hash) delete fields.password_hash;
    if (existing) await conn.query('UPDATE patients SET ? WHERE id = ?', [fields, existing.id]);
    else await conn.query('INSERT INTO patients SET ?', fields);
    counts.patients += 1;
  }

  for (const c of clin.cases || []) {
    const [[pat]] = await conn.query('SELECT id FROM patients WHERE mrn = ?', [c.patient_mrn]);
    if (!pat) throw new Error("Missing sync dependency. Pull checkpoint retained.");
    const fields = {
      case_id: c.case_id, patient_id: pat.id, lab_id: c.lab_id || 1,
      collection_point_id: c.collection_point_id || null, panel_id: c.panel_id || null,
      consultant_id: c.consultant_id || null, booked_by: null, due_at: mysqlDatetime(c.due_at),
      visit_patient:c.visit_patient && typeof c.visit_patient==='object' ? JSON.stringify(c.visit_patient) : c.visit_patient || null,
      booking_key:c.booking_key || null, specimen:c.specimen || 'Taken in Lab',
      result_revision:c.result_revision ?? 0,reviewed_by:c.reviewed_by || null,reviewed_at:c.reviewed_at || null,
      status: c.status || 'PENDING', total: c.total ?? 0, discount_percent: c.discount_percent ?? 0,
      discount_amount: c.discount_amount ?? 0, discount_reason: c.discount_reason || null,
      net: c.net ?? 0, paid: c.paid ?? 0, due_paid: c.due_paid ?? 0, balance: c.balance ?? 0,
      home_sample_collection: c.home_sample_collection ? 1 : 0,
      home_sample_address: c.home_sample_address || null, remarks: c.remarks || null,
      send_slip_on_whatsapp: c.send_slip_on_whatsapp ? 1 : 0,
      print_lab_copy: c.print_lab_copy ? 1 : 0,
      is_printed: c.is_printed ? 1 : 0, is_verified: c.is_verified ? 1 : 0,
      ref_by: c.ref_by || null, signature_id: c.signature_id || null,
    };
    const [[existing]] = await conn.query('SELECT id FROM cases WHERE case_id = ?', [c.case_id]);
    if (existing) {
      const { case_id: _cid, ...updatable } = fields;
      await conn.query('UPDATE cases SET ? WHERE id = ?', [updatable, existing.id]);
    } else {
      await conn.query('INSERT INTO cases SET ?', fields);
    }
    counts.cases += 1;
  }

  for (const ct of clin.caseTests || []) {
    const [[cRow]] = await conn.query('SELECT id FROM cases WHERE case_id = ?', [ct.case_id_string]);
    if (!cRow) throw new Error("Missing sync dependency. Pull checkpoint retained.");
    const fields = {
      case_id: cRow.id, test_id: ct.test_id, charges: ct.charges ?? 0, discount: ct.discount ?? 0,
      due_at:ct.due_at || null,package_id:ct.package_id || null,
      net: ct.net ?? 0, is_urgent: ct.is_urgent ? 1 : 0, is_collected: ct.is_collected ? 1 : 0,
      sample_state: ct.sample_state || (ct.is_collected ? 'COLLECTED' : 'WAITING'),
      sample_events: ct.sample_events && typeof ct.sample_events==='object' ? JSON.stringify(ct.sample_events) : ct.sample_events || null,
      status: ct.status || 'PENDING', outsource_lab_id: ct.outsource_lab_id || null,
      result_value: ct.result_value ?? null, flag: ct.flag || '', result_comments: ct.result_comments || null,
    };
    const [[existing]] = await conn.query('SELECT id FROM case_tests WHERE case_id = ? AND test_id = ?', [cRow.id, ct.test_id]);
    if (existing) await conn.query('UPDATE case_tests SET ? WHERE id = ?', [fields, existing.id]);
    else await conn.query('INSERT INTO case_tests SET ?', fields);
    counts.caseTests += 1;
  }

  for (const cr of clin.caseResults || []) {
    const [[ctRow]] = await conn.query(
      'SELECT ct.id FROM case_tests ct JOIN cases c ON c.id = ct.case_id WHERE c.case_id = ? AND ct.test_id = ?',
      [cr.case_id_string, cr.test_id],
    );
    if (!ctRow) throw new Error("Missing sync dependency. Pull checkpoint retained.");
    const fields = {
      case_test_id: ctRow.id, sub_test_id: cr.sub_test_id,
      result_value: cr.result_value ?? null, flag: cr.flag || '',
      comments: cr.comments || null, entered_by: null, verified_by: null,
    };
    const [[existing]] = await conn.query('SELECT id FROM case_results WHERE case_test_id = ? AND sub_test_id = ?', [ctRow.id, cr.sub_test_id]);
    if (existing) await conn.query('UPDATE case_results SET ? WHERE id = ?', [fields, existing.id]);
    else await conn.query('INSERT INTO case_results SET ?', fields);
    counts.caseResults += 1;
  }

  for (const cp of clin.casePayments || []) {
    const [[cRow]] = await conn.query('SELECT id FROM cases WHERE case_id = ?', [cp.case_id_string]);
    if (!cRow) throw new Error("Missing sync dependency. Pull checkpoint retained.");
    const createdAt = mysqlDatetime(cp.created_at) || mysqlDatetime(new Date());
    const [[existing]] = await conn.query(
      'SELECT id FROM case_payments WHERE case_id = ? AND payment_mode = ? AND amount = ? AND is_due_payment = ? AND created_at = ?',
      [cRow.id, cp.payment_mode || 'Cash', cp.amount ?? 0, cp.is_due_payment ? 1 : 0, createdAt],
    );
    if (!existing) {
      await conn.query(
        'INSERT INTO case_payments (case_id, payment_mode, amount, is_due_payment, received_by, created_at) VALUES (?,?,?,?,?,?)',
        [cRow.id, cp.payment_mode || 'Cash', cp.amount ?? 0, cp.is_due_payment ? 1 : 0, null, createdAt],
      );
      counts.casePayments += 1;
    }
  }

  return counts;
}

async function main() {
  console.log(`Offline sync: local DB ${LOCAL_DB.database} -> cloud ${CLOUD_API_URL}`);
  const conn = await mysql.createConnection(LOCAL_DB);
  try {
    const [tables] = await conn.query(
      `SELECT COUNT(*) AS n FROM information_schema.tables
       WHERE table_schema = ? AND table_name IN ('sync_outbox','sync_log')`, [LOCAL_DB.database]);
    if (tables[0].n < 2) throw new Error(`Local database ${LOCAL_DB.database} has no sync tables. Run: DB_NAME=${LOCAL_DB.database} npm run migrate (in web/backend).`);

    const token = await cloudLogin();
    console.log('Cloud login OK.');

    // 1-4. Push unsynced outbox rows in order (skip permanently stuck rows >= 10 attempts).
    const dryRun = process.argv.includes('--dry-run') || process.env.DRY_RUN === '1';
    const [rows] = await conn.query(
      'SELECT * FROM sync_outbox WHERE synced_at IS NULL AND attempts < 10 ORDER BY created_at, id LIMIT ?', [BATCH_SIZE]);
    console.log(`Outbox: ${rows.length} unsynced record(s).${dryRun ? ' [DRY RUN]' : ''}`);
    const records = [];
    for (const row of rows) {
      const full = await readRow(conn, row.entity, row.entity_id);
      if (!full) {
        if (!dryRun) {
          await conn.query('UPDATE sync_outbox SET attempts=attempts+1, sync_error = ? WHERE id = ?', ['Missing source. Manual review required.', row.id]);
        }
        continue;
      }
      records.push({ _outboxId: row.id, entity: row.entity, entity_id: row.entity_id, operation: row.operation, payload: full });
    }
    let pushed = { applied: 0, conflicts: 0, errors: 0 };
    if (records.length > 0 && !dryRun) {
      const out = await pushBatch(token, records.map(({ _outboxId, ...rest }) => rest));
      const resultsList = Array.isArray(out?.results) ? out.results : [];
      const resultByKey = new Map(resultsList.map((res) => [`${res.entity}:${res.entity_id}`, res]));
      for (let i = 0; i < records.length; i++) {
        const rec = records[i];
        const r = resultByKey.get(`${rec.entity}:${rec.entity_id}`) || resultsList[i];
        if (!r) continue;
        if (r.status === 'applied') {
          pushed.applied += 1;
          await conn.query('UPDATE sync_outbox SET synced_at = NOW(), sync_error = NULL WHERE id = ?', [rec._outboxId]);
        } else if (r.status === 'conflict-server-wins') {
          pushed.conflicts += 1;
          await conn.query('UPDATE sync_outbox SET synced_at = NOW(), sync_error = ? WHERE id = ?', [`conflict-server-wins: ${r.message}`, rec._outboxId]);
          await conn.query(
            "INSERT INTO sync_log (direction, entity, entity_id, status, message) VALUES ('push', ?, ?, 'conflict-server-wins', ?)",
            [rec.entity, rec.entity_id, r.message]);
        } else {
          pushed.errors += 1;
          await conn.query('UPDATE sync_outbox SET attempts = attempts + 1, sync_error = ? WHERE id = ?', [r.message, rec._outboxId]);
        }
      }
      console.log(`Push: ${pushed.applied} applied, ${pushed.conflicts} conflict(s) (server wins), ${pushed.errors} error(s).`);
    }

    // 5. Two-way pull: reference + clinical delta since last completed pull (prefer serverTime watermark).
    const [[lastPull]] = await conn.query(
      "SELECT message, created_at FROM sync_log WHERE direction = 'pull' AND status = 'completed' ORDER BY id DESC LIMIT 1",
    );
    let sinceIso = null;
    if (lastPull?.message) {
      const m = String(lastPull.message).match(/serverTime=(\S+)/);
      if (m) sinceIso = m[1];
    }
    if (!sinceIso && lastPull?.created_at) sinceIso = new Date(lastPull.created_at).toISOString();
    const pulled = await pullReference(token, sinceIso);
    if (dryRun) {
      return { dryRun: true, pendingOutbox: records.length, pulledServerTime: pulled.serverTime };
    }
    await conn.beginTransaction();
    const [pending] = await conn.query('SELECT id FROM sync_outbox WHERE synced_at IS NULL LIMIT 1 FOR UPDATE');
    if (pending.length) {
      await conn.rollback();
      return {pushed,pullDeferred:true};
    }
    const refCounts = await applyReference(conn, pulled.reference || {});
    const clinCounts = await applyClinical(conn, pulled.clinical || {});
    console.log('Pull: reference =', JSON.stringify(refCounts), 'clinical =', JSON.stringify(clinCounts));
    if (pulled.conflicts && pulled.conflicts.length > 0) {
      console.log(`Server reports ${pulled.conflicts.length} push conflict(s) to review (see cloud sync_log).`);
    }
    await conn.query(
      "INSERT INTO sync_log (direction, entity, entity_id, status, message) VALUES ('pull', 'two-way', 0, 'completed', ?)",
      [`serverTime=${pulled.serverTime || new Date().toISOString()} Pushed ${pushed.applied} applied / ${pushed.conflicts} conflicts / ${pushed.errors} errors; pulled ref=${JSON.stringify(refCounts)} clinical=${JSON.stringify(clinCounts)}.`]);
    console.log('Sync complete.');
    await conn.commit();
    return { pushed, refCounts, clinCounts };
  } catch (error) {
    await conn.rollback().catch(()=>{});
    throw error;
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((err) => { console.error(`Sync failed: ${err.message}`); process.exit(1); });
}

module.exports = { runSyncOnce: main, applyReference, applyClinical };
