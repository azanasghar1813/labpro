// Auth endpoints, mirroring the original's shape (Appendix B):
//   GET  /api/v3/Auth/env-url   — service map the frontend loads at startup
//   POST /api/v3/Auth/login     — { userid, password, labname, machineName }
// The loginType (Lab / Reference / Panel / Patient / Support) is accepted in
// the body as `loginType`; the original passed none, defaulting to Lab.
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { pool } = require('../db');

const router = express.Router();

const LOGIN_TYPES = ['Lab', 'Reference', 'Panel', 'Patient', 'Support'];

// Service map. Keys match the observed env-url response (PDF §6.2 / App. B).
// The slip/report links point at this rebuild's own report service placeholder
// (Phase 2); whatsapp_link keeps the original whatsapp:// scheme.
router.get('/env-url', (req, res) => {
  res.json({
    apiUrl: config.apiPublicUrl,
    active_prod: config.apiPublicUrl,
    backup_prod: config.apiPublicUrl,
    whatsapp_link: 'whatsapp://send?phone=',
    slip_link: `${req.protocol}://${req.get('host')}/report/show-slip?`,
    report_link: `${req.protocol}://${req.get('host')}/report/index.html?`,
    server_ip: '',
  });
});

function badLogin(res, message) {
  return res.status(401).json({ error: 'Unauthorized', message });
}

async function loginLab(userid, password, labname) {
  const hasLab = typeof labname === 'string' && labname.trim().length > 0;
  const [rows] = hasLab
    ? await pool.query(
        `SELECT o.id, o.lab_id, o.name, o.role, o.password_hash, o.allow_login
         FROM operators o JOIN labs l ON l.id = o.lab_id
         WHERE o.name = ? AND LOWER(l.name) = LOWER(?)
         ORDER BY o.id`,
        [userid, labname.trim()],
      )
    : await pool.query(
        'SELECT id, lab_id, name, role, password_hash, allow_login FROM operators WHERE name = ? ORDER BY id',
        [userid],
      );
  if (rows.length === 0) return null;
  for (const op of rows) {
    if (!op.allow_login) continue;
    const ok = await bcrypt.compare(password, op.password_hash);
    if (!ok) continue;
    const [permRows] = await pool.query(
      `SELECT p.name FROM operator_permissions op
       JOIN permissions p ON p.id = op.permission_id WHERE op.operator_id = ?`,
      [op.id],
    );
    return {
      kind: 'operator',
      id: op.id,
      userid: op.name,
      role: op.role,
      labId: op.lab_id,
      permissions: permRows.map((r) => r.name),
    };
  }
  return null;
}

// Patient login = the online-report login (Patient Number + Password).
// The slip NEVER prints these credentials (§5 #16 fix, Phase 2); access
// is via the QR code link only.
async function loginPatient(userid, password) {
  const [rows] = await pool.query(
    'SELECT id, mrn, patient_number, full_name, password_hash FROM patients WHERE patient_number = ?',
    [userid],
  );
  if (rows.length === 0) return null;
  const patient = rows[0];
  if (!patient.password_hash) return null;
  const ok = await bcrypt.compare(password, patient.password_hash);
  if (!ok) return null;
  return {
    kind: 'patient',
    id: patient.id,
    userid: patient.patient_number,
    role: 'Patient',
    mrn: patient.mrn,
    fullName: patient.full_name,
    permissions: [], // patients see only their own online report (Phase 2)
  };
}

router.post('/login', async (req, res, next) => {
  try {
    const { userid, password, labname, machineName } = req.body || {};
    const loginType = req.body?.loginType || 'Lab';

    if (!LOGIN_TYPES.includes(loginType)) {
      return res.status(400).json({ error: 'Bad Request', message: `Unknown login type "${loginType}".` });
    }
    if (typeof userid !== 'string' || !userid.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({
        error: 'Bad Request',
        message: loginType === 'Patient'
          ? 'Patient Number and Patient Password are required.'
          : 'User ID and Password are required.',
      });
    }

    // Reference / Panel / Support have no login accounts in this system:
    // consultants, panels and support staff are records, not credentials.
    // Return a real error — never a fake success.
    if (['Reference', 'Panel', 'Support'].includes(loginType)) {
      return badLogin(res, `No account of this type exists. ${loginType} login is not available for this lab. Please contact your lab administrator.`);
    }

    const account = loginType === 'Patient'
      ? await loginPatient(userid.trim(), password)
      : await loginLab(userid.trim(), password, labname);

    if (!account) {
      return badLogin(res, loginType === 'Patient'
        ? 'Invalid Patient Number or Password.'
        : 'Invalid User ID or Password.');
    }

    const token = jwt.sign(
      { operatorId: account.kind === 'operator' ? account.id : null, patientId: account.kind === 'patient' ? account.id : null, loginType, userid: account.userid },
      config.jwt.secret,
      { expiresIn: config.jwt.expiresIn },
    );

    // labname / machineName are recorded for the audit trail (Phase 3 Audit);
    // they are accepted here exactly as the original client sends them.
    void labname; void machineName;

    return res.json({
      token,
      tokenType: 'Bearer',
      loginType,
      user: {
        id: account.id,
        userid: account.userid,
        role: account.role,
        labId: account.labId ?? null,
        mrn: account.mrn ?? null,
        fullName: account.fullName ?? null,
        permissions: account.permissions,
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
