// JWT authentication middleware.
// Mirrors the original behaviour: token in the Authorization header
// (Bearer <token>); 401 logs the client out, 403 means "forbidden".
const jwt = require('jsonwebtoken');
const config = require('../config');
const { pool } = require('../db');

async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Unauthorized', message: 'Missing auth token. Please sign in.' });
  let payload;
  try {
    payload = jwt.verify(token, config.jwt.secret);
  } catch {
    return res.status(401).json({ error: 'Unauthorized', message: 'Session expired or invalid. Please sign in again.' });
  }
  try {
    if (payload.patientId) {
      // Patient (online-report) login: identity comes from the patients table.
      const [rows] = await pool.query(
        'SELECT id, mrn, patient_number, full_name FROM patients WHERE id = ?',
        [payload.patientId],
      );
      if (rows.length === 0) return res.status(401).json({ error: 'Unauthorized', message: 'Patient account no longer exists.' });
      req.user = { id: rows[0].id, userid: rows[0].patient_number, role: 'Patient', kind: 'patient', mrn: rows[0].mrn, fullName: rows[0].full_name, loginType: 'Patient', permissions: [] };
      return next();
    }
    const [rows] = await pool.query(
      'SELECT id, lab_id, name AS userid, role, allow_login FROM operators WHERE id = ? AND allow_login = 1',
      [payload.operatorId],
    );
    if (rows.length === 0) return res.status(401).json({ error: 'Unauthorized', message: 'Account is disabled or no longer exists.' });
    req.user = { ...rows[0], kind: 'operator', loginType: payload.loginType || 'Lab' };
    return next();
  } catch (err) {
    return next(err);
  }
}

// Load the caller's permission names onto req.user.permissions.
async function loadPermissions(req, res, next) {
  try {
    if (req.user.kind === 'patient') return next(); // patients have no operator permissions
    const [rows] = await pool.query(
      `SELECT p.name FROM operator_permissions op
       JOIN permissions p ON p.id = op.permission_id
       WHERE op.operator_id = ?`,
      [req.user.id],
    );
    req.user.permissions = rows.map((r) => r.name);
    return next();
  } catch (err) {
    return next(err);
  }
}

// Route guard: the caller must hold the named permission (exact §3.16 names).
function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user.permissions || !req.user.permissions.includes(permission)) {
      return res.status(403).json({
        error: 'Forbidden',
        message: `You do not have the "${permission}" permission. Ask your lab administrator for access.`,
      });
    }
    return next();
  };
}

// Route guard: the caller must hold at least one of the named permissions
// (used for shared reference data needed by several Phase 1 screens).
function requireAnyPermission(...permissions) {
  return (req, res, next) => {
    if (!req.user.permissions || !permissions.some((p) => req.user.permissions.includes(p))) {
      return res.status(403).json({
        error: 'Forbidden',
        message: `You do not have any of the required permissions (${permissions.join(', ')}). Ask your lab administrator for access.`,
      });
    }
    return next();
  };
}

module.exports = { authenticate, loadPermissions, requirePermission, requireAnyPermission };
