const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../src/db');
const router = require('../src/routes/reports');

test('pending report is a staff-only draft until release', async (t) => {
  const record = { id: 1, lab_id: 2, patient_id: 3, case_id: 'TEST', status: 'PENDING', is_verified: 0, balance: 200 };
  const line = { id: 4, test_name: 'Example', sample_state: 'WAITING', is_collected: 0, result_value: null };
  t.mock.method(pool, 'query', async sql => {
    assert.match(sql.trim(), /^SELECT/);
    if (sql.includes('FROM cases c')) return [[record]];
    if (sql.includes('FROM labs')) return [[{ id: 2, allow_print_with_balance: 0 }]];
    if (sql.includes('FROM case_tests ct')) return [[line]];
    if (sql.includes('FROM signatures') || sql.includes('FROM case_result_history')) return [[]];
    throw Error('Unexpected query');
  });
  const staff = { kind: 'operator', lab_id: 2, permissions: ['Result Entry'] };
  async function request(action = 'report', user = staff) {
    const route = router.stack.find(r => r.route?.path === '/cases/:id/' + action).route;
    const res = { code: 200, status(n) { this.code = n; return this; }, json(body) { this.body = body; } };
    await route.stack.at(-1).handle({ user, params: { id: 'TEST' }, body: { kind: 'report' } }, res, e => { throw e; });
    return res;
  }
  const draft = await request();
  assert.equal(draft.code, 200);
  assert.equal(draft.body.draft, true);
  assert.equal(draft.body.ready, false);
  assert.match(draft.body.tests[0].nextStep, /Collect sample/);
  assert.ok(!draft.body.signatures && !draft.body.reportUrl);
  assert.equal((await request('report', { kind: 'patient', id: 3 })).code, 409);
  assert.equal((await request('report', { ...staff, permissions: [] })).code, 404);
  for (const action of ['report.pdf', 'print', 'whatsapp']) assert.equal((await request(action)).code, 409);
  Object.assign(line, { sample_state: 'RECEIVED', is_collected: 1, result_value: '0', status: 'READY' });
  assert.match((await request()).body.readyMessage, /Verification/);
  record.status = 'CANCELLED';
  assert.equal((await request()).code, 409);
  Object.assign(record, { status: 'READY', is_verified: 1 });
  assert.equal((await request()).body.ready, true);
});
