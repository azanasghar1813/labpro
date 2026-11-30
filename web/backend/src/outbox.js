// App-level outbox helper (replaces the 9 MySQL triggers removed from
// 004_phase4.sql for TiDB Cloud compatibility). Inserts one row into
// sync_outbox on the SAME connection/transaction as the main write.
//
// Pass { skipOutbox: true } ONLY on paths that apply already-synced data
// (such as sync/push) so they do not re-queue into sync_outbox.

async function writeOutbox(conn, entity, entityId, operation, payload, { skipOutbox = false } = {}) {
  if (skipOutbox) return;
  await conn.query(
    'INSERT INTO sync_outbox (entity, entity_id, operation, payload) VALUES (?, ?, ?, ?)',
    [entity, entityId, operation, JSON.stringify(payload)],
  );
}

async function writeCaseOutbox(conn, caseDbId, operation = 'UPDATE', opts) {
  if (opts?.skipOutbox) return;
  const [[c]] = await conn.query(
    'SELECT id, case_id, patient_id, status, total, net, balance FROM cases WHERE id = ?',
    [caseDbId],
  );
  if (!c) return;
  await writeOutbox(conn, 'cases', c.id, operation, {
    case_id: c.case_id,
    patient_id: c.patient_id,
    status: c.status,
    total: c.total,
    net: c.net,
    balance: c.balance,
  }, opts);
}

async function writeCaseTestOutbox(conn, caseTestId, operation = 'UPDATE', opts) {
  if (opts?.skipOutbox) return;
  const [[ct]] = await conn.query(
    'SELECT id, case_id, test_id, status FROM case_tests WHERE id = ?',
    [caseTestId],
  );
  if (!ct) return;
  await writeOutbox(conn, 'case_tests', ct.id, operation, {
    case_id: ct.case_id,
    test_id: ct.test_id,
    status: ct.status,
  }, opts);
}

async function writeCaseTestsOutboxForCase(conn, caseDbId, opts) {
  if (opts?.skipOutbox) return;
  const [rows] = await conn.query(
    'SELECT id, case_id, test_id, status FROM case_tests WHERE case_id = ?',
    [caseDbId],
  );
  for (const ct of rows) {
    await writeOutbox(conn, 'case_tests', ct.id, 'UPDATE', {
      case_id: ct.case_id,
      test_id: ct.test_id,
      status: ct.status,
    }, opts);
  }
}

module.exports = {
  writeOutbox,
  writeCaseOutbox,
  writeCaseTestOutbox,
  writeCaseTestsOutboxForCase,
};
