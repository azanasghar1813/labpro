// Phase 0 data APIs under /api/v2.
// Only what the dashboard needs today: the caller's own profile and the
// dashboard counters. Everything is real data from MySQL — no cases are
// seeded in Phase 0, so every counter is 0 until Phase 1 creates bookings.
const express = require('express');
const { pool } = require('../db');
const { authenticate, loadPermissions, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, loadPermissions);

// The logged-in operator, with their permission list (drives the sidebar).
// For a patient login this returns the patient's own identity instead.
router.get('/me', (req, res) => {
  if (req.user.kind === 'patient') {
    return res.json({
      id: req.user.id, userid: req.user.userid, role: 'Patient',
      mrn: req.user.mrn, fullName: req.user.fullName, permissions: [],
    });
  }
  res.json({
    id: req.user.id,
    userid: req.user.userid,
    role: req.user.role,
    labId: req.user.lab_id,
    permissions: req.user.permissions,
  });
});

// Quick Search (dashboard top bar): real search over patients and cases by
// name, phone, MRN or case ID. Returns [] when nothing matches — in Phase 0
// there are no cases yet, so an empty result is the honest answer.
router.get('/search/quick', requirePermission('Search'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ results: [] });
    const like = `%${q}%`;
    const labId = req.user.lab_id;
    const [rows] = await pool.query(
      `SELECT p.id AS patient_id, p.mrn, p.full_name, p.phone,
              c.id AS case_db_id, c.case_id, c.status, c.total, c.balance, c.created_at
       FROM cases c
       JOIN patients p ON p.id = c.patient_id
       WHERE c.lab_id = ? AND (p.full_name LIKE ? OR p.phone LIKE ? OR p.mrn LIKE ? OR c.case_id LIKE ?)
       ORDER BY c.created_at DESC LIMIT 20`,
      [labId, like, like, like, like],
    );
    return res.json({ results: rows });
  } catch (err) {
    return next(err);
  }
});

// Patient's own cases (online-report view). A patient only ever sees
// their own rows; the list is empty in Phase 0 (no cases seeded).
router.get('/patient/cases', async (req, res, next) => {
  try {
    if (req.user.kind !== 'patient') return res.status(403).json({ error: 'Forbidden', message: 'This view is for patient logins only.' });
    const [rows] = await pool.query(
      `SELECT case_id, status, total, net, paid, balance, created_at
       FROM cases WHERE patient_id = ? ORDER BY created_at DESC`,
      [req.user.id],
    );
    return res.json({ patient: { mrn: req.user.mrn, fullName: req.user.fullName }, cases: rows });
  } catch (err) {
    return next(err);
  }
});

// Dashboard counters (§3.1). Patients = distinct patients with a case;
// samples = case tests. All 0 in Phase 0.
router.get('/dashboard/summary', requirePermission('Dashboard'), async (req, res, next) => {
  try {
    const labId = req.user.lab_id;
    const [[patients]] = await pool.query('SELECT COUNT(DISTINCT patient_id) AS total FROM cases WHERE lab_id = ?', [labId]);
    const [[todayPatients]] = await pool.query(
      'SELECT COUNT(DISTINCT patient_id) AS total FROM cases WHERE lab_id = ? AND DATE(created_at) = CURDATE()',
      [labId],
    );
    const [[todaySamples]] = await pool.query(
      `SELECT COUNT(*) AS total FROM case_tests ct
       JOIN cases c ON c.id = ct.case_id WHERE c.lab_id = ? AND DATE(c.created_at) = CURDATE()`,
      [labId],
    );
    const [[completed]] = await pool.query(
      `SELECT COUNT(*) AS total FROM case_tests ct
       JOIN cases c ON c.id = ct.case_id
       WHERE c.lab_id = ? AND DATE(c.created_at) = CURDATE() AND ct.status IN ('READY','VERIFIED','PRINTED')`,
      [labId],
    );
    const [[pending]] = await pool.query(
      `SELECT COUNT(*) AS total FROM case_tests ct
       JOIN cases c ON c.id = ct.case_id
       WHERE c.lab_id = ? AND DATE(c.created_at) = CURDATE() AND ct.status = 'PENDING'`,
      [labId],
    );
    res.json({
      totalPatientsServed: patients.total,
      todayPatients: todayPatients.total,
      todaySamples: todaySamples.total,
      completedSamples: completed.total,
      pendingSamples: pending.total,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
