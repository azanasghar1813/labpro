// TayyahLab Pro offline sync engine (outbox pattern).
//
// The lab PC runs the SAME stack locally (local MariaDB/MySQL + the
// backend API + the built frontend) with NO internet. Every local write
// is recorded in the local `sync_outbox` table by database triggers
// (migration 004_phase4). When internet returns, this engine:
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
//   CLOUD_API_URL=http://localhost:4002 SYNC_USER="demo demo" \
//   SYNC_PASSWORD=demo123 node sync.js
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
const SYNC_USER = process.env.SYNC_USER || 'demo demo';
const SYNC_PASSWORD = process.env.SYNC_PASSWORD || 'demo123';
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

async function cloudLogin() {
  const res = await fetch(`${CLOUD_API_URL}/api/v3/Auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userid: SYNC_USER, password: SYNC_PASSWORD, labname: 'Tayyah Medical Store', machineName: 'offline-sync', loginType: 'Lab' }),
  });
  const body = await res.json().catch(() => ({}));
  const token = body.token || body.accessToken || (body.data && body.data.token);
  if (!res.ok || !token) throw new Error(`Cloud login failed (HTTP ${res.status}): ${body.message || 'no token'}`);
  return token;
}

async function pushBatch(token, records) {
  const res = await fetch(`${CLOUD_API_URL}/api/v2/sync/push`, {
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
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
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
  await upsert('tests', ref.tests, ['id', 'department_id', 'name', 'short_code', 'report_heading', 'price', 'specimen', 'container', 'pattern', 'due_hours', 'is_active', 'is_special', 'is_semi_special', 'is_out_source', 'result_template', 'description']);
  await upsert('sub_tests', ref.subTests, ['id', 'test_id', 'taid', 'name', 'units', 'ref_min', 'ref_max', 'ref_min_female', 'ref_max_female', 'min_critical', 'max_critical', 'printable', 'display_number']);
  await upsert('panels', ref.panels, ['id', 'lab_id', 'name', 'contact', 'address', 'email', 'print_rates', 'is_cash_panel', 'is_active']);
  await upsert('panel_test_rates', ref.panelRates, ['id', 'panel_id', 'test_id', 'price', 'is_authorized']);
  await upsert('collection_points', ref.collectionPoints, ['id', 'lab_id', 'name', 'contact', 'address', 'is_active']);
  await upsert('consultants', ref.consultants, ['id', 'lab_id', 'name', 'mobile', 'address', 'share_type', 'share_value', 'is_active']);
  // Lab settings sync down (server wins for reference data).
  if (ref.lab && ref.lab.id) {
    const { id: _id, created_at: _c, updated_at: _u, ...labFields } = ref.lab;
    await conn.query('UPDATE labs SET ? WHERE id = ?', [labFields, ref.lab.id]);
    counts.labs = 1;
  }
  return counts;
}

async function main() {
  console.log(`Offline sync: local DB ${LOCAL_DB.database} -> cloud ${CLOUD_API_URL}`);
  const conn = await mysql.createConnection(LOCAL_DB);
  try {
    // The outbox tables come from migration 004_phase4 — fail loudly
    // when the local DB was never migrated.
    const [tables] = await conn.query(
      `SELECT COUNT(*) AS n FROM information_schema.tables
       WHERE table_schema = ? AND table_name IN ('sync_outbox','sync_log')`, [LOCAL_DB.database]);
    if (tables[0].n < 2) throw new Error(`Local database ${LOCAL_DB.database} has no sync tables. Run: DB_NAME=${LOCAL_DB.database} npm run migrate (in web/backend).`);

    const token = await cloudLogin();
    console.log('Cloud login OK.');

    // 1-4. Push unsynced outbox rows in order.
    const [rows] = await conn.query(
      'SELECT * FROM sync_outbox WHERE synced_at IS NULL ORDER BY created_at, id LIMIT ?', [BATCH_SIZE]);
    console.log(`Outbox: ${rows.length} unsynced record(s).`);
    const records = [];
    for (const row of rows) {
      const full = await readRow(conn, row.entity, row.entity_id);
      if (!full) {
        // Row deleted locally after the outbox entry: drop the entry.
        await conn.query('UPDATE sync_outbox SET synced_at = NOW(), sync_error = ? WHERE id = ?', ['Source row no longer exists locally.', row.id]);
        continue;
      }
      records.push({ entity: row.entity, entity_id: row.entity_id, operation: row.operation, payload: full });
    }
    let pushed = { applied: 0, conflicts: 0, errors: 0 };
    if (records.length > 0) {
      const out = await pushBatch(token, records);
      // Phase 6 fix: match results to records POSITIONALLY. The old code
      // keyed by `${entity}:${entity_id}` — but one batch can hold two
      // outbox rows for the same record (e.g. an INSERT plus a later
      // UPDATE after a local re-key), and the Map collapsed them: the
      // UPDATE's result overwrote the INSERT's, so applied rows were
      // reported (and marked) as conflicts. The server returns results in
      // the same order as the records it was sent.
      for (let i = 0; i < records.length; i++) {
        const rec = records[i];
        const r = out.results[i];
        if (!r) continue;
        if (r.status === 'applied') {
          pushed.applied += 1;
          await conn.query('UPDATE sync_outbox SET synced_at = NOW(), sync_error = NULL WHERE entity = ? AND entity_id = ? AND synced_at IS NULL', [rec.entity, rec.entity_id]);
        } else if (r.status === 'conflict-server-wins') {
          pushed.conflicts += 1;
          await conn.query('UPDATE sync_outbox SET synced_at = NOW(), sync_error = ? WHERE entity = ? AND entity_id = ? AND synced_at IS NULL', [`conflict-server-wins: ${r.message}`, rec.entity, rec.entity_id]);
          await conn.query(
            "INSERT INTO sync_log (direction, entity, entity_id, status, message) VALUES ('push', ?, ?, 'conflict-server-wins', ?)",
            [rec.entity, rec.entity_id, r.message]);
        } else {
          pushed.errors += 1;
          await conn.query('UPDATE sync_outbox SET attempts = attempts + 1, sync_error = ? WHERE entity = ? AND entity_id = ? AND synced_at IS NULL', [r.message, rec.entity, rec.entity_id]);
        }
      }
      console.log(`Push: ${pushed.applied} applied, ${pushed.conflicts} conflict(s) (server wins), ${pushed.errors} error(s).`);
    }

    // 5. Pull reference data down (server wins, read-only locally).
    const pulled = await pullReference(token, null);
    const counts = await applyReference(conn, pulled.reference || {});
    console.log('Pull: reference data upserted locally:', JSON.stringify(counts));
    if (pulled.conflicts && pulled.conflicts.length > 0) {
      console.log(`Server reports ${pulled.conflicts.length} push conflict(s) to review (see cloud sync_log).`);
    }
    await conn.query(
      "INSERT INTO sync_log (direction, entity, entity_id, status, message) VALUES ('pull', 'reference', 0, 'completed', ?)",
      [`Pushed ${pushed.applied} applied / ${pushed.conflicts} conflicts / ${pushed.errors} errors; pulled reference data ${JSON.stringify(counts)}.`]);
    console.log('Sync complete.');
  } finally {
    await conn.end();
  }
}

main().catch((err) => { console.error(`Sync failed: ${err.message}`); process.exit(1); });
