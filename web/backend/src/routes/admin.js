// Phase 3 admin & settings APIs under /api/v2 — Operators, Collection
// Points, Panels, Panel Authorization, Test Prices, Test Setting, Test
// Packages, Test Sequence, Formulas, Out Source Labs, Signatures,
// Lab Setting (full) and password change. All routes are JWT
// authenticated and permission-gated per the 25-permission matrix
// (§3.16). Passwords are never returned in any response and are only
// ever stored as bcrypt hashes.
const express = require('express');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { pool } = require('../db');
const { writeOutbox } = require('../outbox');
const { authenticate, loadPermissions, requirePermission, requireAnyPermission } = require('../middleware/auth');
const { evaluateFormula, roundTo } = require('../lib/formulas');

const router = express.Router();
router.use(authenticate, loadPermissions);

function bad(res, message) { return res.status(400).json({ error: 'Bad Request', message }); }
function notFound(res, message) { return res.status(404).json({ error: 'Not Found', message }); }
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function boolVal(v) { return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0; }
// MariaDB returns DECIMAL as string; normalise for JSON.
function money(v) { return v === null || v === undefined ? null : Number(v); }

const labIdOf = (req) => req.user.lab_id;

// ---- permissions list ------------------------------------------------------
// The 25 exact permission names (§3.16), returned for the operator form.
router.get('/permissions', requirePermission('Operator'), async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT id, name FROM permissions ORDER BY id');
    res.json({ permissions: rows });
  } catch (err) { next(err); }
});

// ---- operators -------------------------------------------------------------
// No password_hash is ever selected or returned by any operator query.

async function operatorRow(id, labId) {
  const [[op]] = await pool.query(
    'SELECT id, lab_id, name, designation, contact, role, allow_login FROM operators WHERE id = ? AND lab_id = ?',
    [id, labId],
  );
  if (!op) return null;
  const [perms] = await pool.query(
    `SELECT p.name FROM operator_permissions op JOIN permissions p ON p.id = op.permission_id
     WHERE op.operator_id = ? ORDER BY p.id`, [id],
  );
  return { ...op, allowLogin: op.allow_login === 1, permissions: perms.map((r) => r.name) };
}

router.get('/operators', requirePermission('Operator'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, name, designation, contact, role, allow_login FROM operators WHERE lab_id = ? ORDER BY id',
      [labIdOf(req)],
    );
    const out = [];
    for (const r of rows) out.push(await operatorRow(r.id, labIdOf(req)));
    res.json({ operators: out });
  } catch (err) { next(err); }
});

router.post('/operators', requirePermission('Operator'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    const errors = [];
    if (!b.name || !String(b.name).trim()) errors.push('Operator Name is required.');
    if (!b.password || String(b.password).length < 6) errors.push('Password is required (at least 6 characters).');
    if (b.permissions !== undefined && !Array.isArray(b.permissions)) errors.push('Permissions must be a list of permission names.');
    if (errors.length > 0) return bad(res, errors.join(' '));
    const [permRows] = await pool.query('SELECT id, name FROM permissions');
    const permByName = new Map(permRows.map((p) => [p.name, p.id]));
    const wanted = [...new Set(b.permissions || [])];
    const unknown = wanted.filter((p) => !permByName.has(p));
    if (unknown.length > 0) return bad(res, `Unknown permission(s): ${unknown.join(', ')}.`);
    const callerIsAdmin = String(req.user.role || '').toUpperCase() === 'ADMIN';
    if (!callerIsAdmin) {
      if (String(b.role || '').toUpperCase() === 'ADMIN') {
        return res.status(403).json({ error: 'Forbidden', message: 'Only an Admin can assign the ADMIN role.' });
      }
      const callerPerms = new Set(req.user.permissions || []);
      const escalated = wanted.filter((p) => !callerPerms.has(p));
      if (escalated.length > 0) {
        return res.status(403).json({ error: 'Forbidden', message: `Cannot grant permissions you do not hold: ${escalated.join(', ')}.` });
      }
    }
    const hash = await bcrypt.hash(String(b.password), 10);
    await conn.beginTransaction();
    let opId;
    try {
      const [ins] = await conn.query(
        'INSERT INTO operators (lab_id, name, password_hash, designation, contact, role, allow_login) VALUES (?,?,?,?,?,?,?)',
        [labIdOf(req), String(b.name).trim(), hash, b.designation || null, b.contact || null,
         b.role || 'RECEPTION', b.allowLogin === false ? 0 : 1],
      );
      opId = ins.insertId;
    } catch (err) {
      await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY') return bad(res, `An operator named "${String(b.name).trim()}" already exists.`);
      throw err;
    }
    for (const p of wanted) await conn.query('INSERT INTO operator_permissions (operator_id, permission_id) VALUES (?,?)', [opId, permByName.get(p)]);
    await conn.commit();
    res.status(201).json(await operatorRow(opId, labIdOf(req)));
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

router.put('/operators/:id', requirePermission('Operator'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    const existing = await operatorRow(Number(req.params.id), labIdOf(req));
    if (!existing) return notFound(res, 'Operator not found.');
    if (b.permissions !== undefined && !Array.isArray(b.permissions)) return bad(res, 'Permissions must be a list of permission names.');
    const [permRows] = await pool.query('SELECT id, name FROM permissions');
    const permByName = new Map(permRows.map((p) => [p.name, p.id]));
    const wanted = b.permissions === undefined ? null : [...new Set(b.permissions)];
    if (wanted) {
      const unknown = wanted.filter((p) => !permByName.has(p));
      if (unknown.length > 0) return bad(res, `Unknown permission(s): ${unknown.join(', ')}.`);
    }
    const callerIsAdmin = String(req.user.role || '').toUpperCase() === 'ADMIN';
    if (!callerIsAdmin) {
      if (existing.id === req.user.id && (b.role !== undefined || wanted !== null)) {
        return res.status(403).json({ error: 'Forbidden', message: 'You cannot modify your own role or permissions.' });
      }
      if (String(b.role || '').toUpperCase() === 'ADMIN') {
        return res.status(403).json({ error: 'Forbidden', message: 'Only an Admin can assign the ADMIN role.' });
      }
      if (wanted) {
        const callerPerms = new Set(req.user.permissions || []);
        const escalated = wanted.filter((p) => !callerPerms.has(p));
        if (escalated.length > 0) {
          return res.status(403).json({ error: 'Forbidden', message: `Cannot grant permissions you do not hold: ${escalated.join(', ')}.` });
        }
      }
    }
    await conn.beginTransaction();
    const fields = [];
    const params = [];
    if (b.name !== undefined) { if (!String(b.name).trim()) { await conn.rollback(); return bad(res, 'Operator Name is required.'); } fields.push('name = ?'); params.push(String(b.name).trim()); }
    if (b.designation !== undefined) { fields.push('designation = ?'); params.push(b.designation || null); }
    if (b.contact !== undefined) { fields.push('contact = ?'); params.push(b.contact || null); }
    if (b.role !== undefined) { fields.push('role = ?'); params.push(b.role || 'RECEPTION'); }
    if (b.allowLogin !== undefined) { fields.push('allow_login = ?'); params.push(b.allowLogin ? 1 : 0); }
    if (b.password) {
      if (String(b.password).length < 6) { await conn.rollback(); return bad(res, 'New password must be at least 6 characters.'); }
      fields.push('password_hash = ?'); params.push(await bcrypt.hash(String(b.password), 10));
    }
    try {
      if (fields.length > 0) {
        params.push(existing.id);
        await conn.query(`UPDATE operators SET ${fields.join(', ')} WHERE id = ?`, params);
      }
    } catch (err) {
      await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY') return bad(res, 'An operator with that name already exists.');
      throw err;
    }
    if (wanted !== null) {
      await conn.query('DELETE FROM operator_permissions WHERE operator_id = ?', [existing.id]);
      for (const p of wanted) await conn.query('INSERT INTO operator_permissions (operator_id, permission_id) VALUES (?,?)', [existing.id, permByName.get(p)]);
    }
    await conn.commit();
    res.json(await operatorRow(existing.id, labIdOf(req)));
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

router.delete('/operators/:id', requirePermission('Operator'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (id === req.user.id) return bad(res, 'You cannot delete your own account while signed in.');
    const [r] = await pool.query('DELETE FROM operators WHERE id = ? AND lab_id = ?', [id, labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Operator not found.');
    res.json({ message: 'Operator deleted successfully.' });
  } catch (err) { next(err); }
});

// ---- collection points -----------------------------------------------------

router.get('/collection-points', requireAnyPermission('Collection Point', 'Reception', 'Search'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const where = ['lab_id = ?'];
    const params = [labIdOf(req)];
    if (q) { where.push('(name LIKE ? OR contact LIKE ? OR address LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    const [rows] = await pool.query(
      `SELECT id, name, contact, address, is_active FROM collection_points WHERE ${where.join(' AND ')} ORDER BY id`,
      params,
    );
    res.json({ collectionPoints: rows.map((r) => ({ ...r, isActive: r.is_active === 1 })) });
  } catch (err) { next(err); }
});

router.post('/collection-points', requirePermission('Collection Point'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) return bad(res, 'Collection Point Name is required.');
    try {
      const [ins] = await pool.query(
        'INSERT INTO collection_points (lab_id, name, contact, address, is_active) VALUES (?,?,?,?,?)',
        [labIdOf(req), String(b.name).trim(), b.contact || null, b.address || null, b.isActive === false ? 0 : 1],
      );
      const [[row]] = await pool.query('SELECT id, name, contact, address, is_active FROM collection_points WHERE id = ?', [ins.insertId]);
      res.status(201).json({ ...row, isActive: row.is_active === 1 });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return bad(res, `A collection point named "${String(b.name).trim()}" already exists.`);
      throw err;
    }
  } catch (err) { next(err); }
});

router.put('/collection-points/:id', requirePermission('Collection Point'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (b.name !== undefined && !String(b.name).trim()) return bad(res, 'Collection Point Name is required.');
    const fields = [];
    const params = [];
    if (b.name !== undefined) {
      const trimmedName = String(b.name).trim();
      if (!trimmedName) return bad(res, 'Parameter name is required.');
      fields.push('name = ?');
      params.push(trimmedName);
    }
    if (b.contact !== undefined) { fields.push('contact = ?'); params.push(b.contact || null); }
    if (b.address !== undefined) { fields.push('address = ?'); params.push(b.address || null); }
    if (b.isActive !== undefined) { fields.push('is_active = ?'); params.push(b.isActive ? 1 : 0); }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(Number(req.params.id), labIdOf(req));
    try {
      const [r] = await pool.query(`UPDATE collection_points SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
      if (r.affectedRows === 0) return notFound(res, 'Collection point not found.');
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return bad(res, 'A collection point with that name already exists.');
      throw err;
    }
    const [[row]] = await pool.query('SELECT id, name, contact, address, is_active FROM collection_points WHERE id = ?', [Number(req.params.id)]);
    res.json({ ...row, isActive: row.is_active === 1 });
  } catch (err) { next(err); }
});

router.delete('/collection-points/:id', requirePermission('Collection Point'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM collection_points WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Collection point not found.');
    res.json({ message: 'Collection point deleted successfully.' });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED') {
      return bad(res, 'This collection point is used by existing cases and cannot be deleted. Deactivate it instead.');
    }
    next(err);
  }
});

// ---- panels ----------------------------------------------------------------

async function panelRow(id, labId) {
  const [[row]] = await pool.query(
    'SELECT id, name, contact, address, email, print_rates, is_cash_panel, is_active FROM panels WHERE id = ? AND lab_id = ?',
    [id, labId],
  );
  if (!row) return null;
  return { ...row, isCashPanel: row.is_cash_panel === 1, isActive: row.is_active === 1 };
}

router.get('/panels', requireAnyPermission('Panel', 'Reception', 'Search'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const where = ['lab_id = ?'];
    const params = [labIdOf(req)];
    if (q) { where.push('(name LIKE ? OR contact LIKE ? OR email LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    const [rows] = await pool.query(`SELECT id, name, contact, address, email, print_rates, is_cash_panel, is_active FROM panels WHERE ${where.join(' AND ')} ORDER BY id`, params);
    const [[lab]] = await pool.query('SELECT default_panel_id FROM labs WHERE id = ?', [labIdOf(req)]);
    res.json({
      panels: rows.map((r) => ({ ...r, isCashPanel: r.is_cash_panel === 1, isActive: r.is_active === 1 })),
      defaultPanelId: lab?.default_panel_id ?? null,
    });
  } catch (err) { next(err); }
});

router.post('/panels', requirePermission('Panel'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) return bad(res, 'Panel Name is required.');
    if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) return bad(res, 'Email is not valid.');
    try {
      const [ins] = await pool.query(
        'INSERT INTO panels (lab_id, name, contact, address, email, print_rates, is_cash_panel, is_active) VALUES (?,?,?,?,?,?,?,?)',
        [labIdOf(req), String(b.name).trim(), b.contact || null, b.address || null, b.email || null,
         b.printRates || 'Nothing', b.isCashPanel ? 1 : 0, b.isActive === false ? 0 : 1],
      );
      res.status(201).json(await panelRow(ins.insertId, labIdOf(req)));
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return bad(res, `A panel named "${String(b.name).trim()}" already exists.`);
      throw err;
    }
  } catch (err) { next(err); }
});

router.put('/panels/:id', requirePermission('Panel'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (b.name !== undefined && !String(b.name).trim()) return bad(res, 'Panel Name is required.');
    if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) return bad(res, 'Email is not valid.');
    const fields = [];
    const params = [];
    if (b.name !== undefined) {
      const trimmedName = String(b.name).trim();
      if (!trimmedName) return bad(res, 'Parameter name is required.');
      fields.push('name = ?');
      params.push(trimmedName);
    }
    if (b.contact !== undefined) { fields.push('contact = ?'); params.push(b.contact || null); }
    if (b.address !== undefined) { fields.push('address = ?'); params.push(b.address || null); }
    if (b.email !== undefined) { fields.push('email = ?'); params.push(b.email || null); }
    if (b.printRates !== undefined) { fields.push('print_rates = ?'); params.push(b.printRates || null); }
    if (b.isCashPanel !== undefined) { fields.push('is_cash_panel = ?'); params.push(b.isCashPanel ? 1 : 0); }
    if (b.isActive !== undefined) { fields.push('is_active = ?'); params.push(b.isActive ? 1 : 0); }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(Number(req.params.id), labIdOf(req));
    try {
      const [r] = await pool.query(`UPDATE panels SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
      if (r.affectedRows === 0) return notFound(res, 'Panel not found.');
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return bad(res, 'A panel with that name already exists.');
      throw err;
    }
    res.json(await panelRow(Number(req.params.id), labIdOf(req)));
  } catch (err) { next(err); }
});

router.delete('/panels/:id', requirePermission('Panel'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM panels WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Panel not found.');
    await pool.query('UPDATE labs SET default_panel_id = NULL WHERE id = ? AND default_panel_id = ?', [labIdOf(req), Number(req.params.id)]);
    res.json({ message: 'Panel deleted successfully.' });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED') {
      return bad(res, 'This panel is used by existing cases and cannot be deleted. Deactivate it instead.');
    }
    next(err);
  }
});

// Assign Panel (§3.18): the chosen panel becomes the lab's default panel
// for new bookings.
router.put('/panels/:id/assign', requirePermission('Panel'), async (req, res, next) => {
  try {
    const row = await panelRow(Number(req.params.id), labIdOf(req));
    if (!row) return notFound(res, 'Panel not found.');
    await pool.query('UPDATE labs SET default_panel_id = ? WHERE id = ?', [row.id, labIdOf(req)]);
    res.json({ message: `"${row.name}" is now the default panel for new bookings.`, defaultPanelId: row.id });
  } catch (err) { next(err); }
});

// ---- panel authorization ---------------------------------------------------
// GET /panel-authorization?panelId=&q=&page=&pageSize= — every test with
// the panel's price / authorized flag (panel price falls back to the
// catalog price when no rate exists yet).
router.get('/panel-authorization', requirePermission('Panel'), async (req, res, next) => {
  try {
    const panelId = num(req.query.panelId);
    const q = String(req.query.q || '').trim();
    const pageSize = Math.min(100, Math.max(10, num(req.query.pageSize) || 50));
    const page = Math.max(1, num(req.query.page) || 1);
    if (panelId) {
      const [[p]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [panelId, labIdOf(req)]);
      if (!p) return bad(res, 'Panel not found for this lab.');
    }
    const where = ['t.is_active = 1'];
    const params = [];
    if (q) { where.push('(t.name LIKE ? OR t.short_code LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    const [[count]] = await pool.query(
      `SELECT COUNT(*) AS total FROM tests t WHERE ${where.join(' AND ')}`, params,
    );
    const [rows] = await pool.query(
      `SELECT t.id, t.name, t.price,
              ptr.price AS panel_price, ptr.is_authorized
       FROM tests t
       LEFT JOIN panel_test_rates ptr ON ptr.test_id = t.id AND ptr.panel_id = ?
       WHERE ${where.join(' AND ')}
       ORDER BY t.name LIMIT ? OFFSET ?`,
      [panelId || 0, ...params, pageSize, (page - 1) * pageSize],
    );
    const [[rateCount]] = panelId
      ? await pool.query('SELECT COUNT(*) AS total FROM panel_test_rates WHERE panel_id = ?', [panelId])
      : [{ total: 0 }];
    res.json({
      total: count.total,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(count.total / pageSize)),
      hasRateList: Number(rateCount.total) > 0,
      tests: rows.map((r) => ({
        id: r.id, name: r.name, catalogPrice: money(r.price),
        price: r.panel_price === null ? money(r.price) : money(r.panel_price),
        isAuthorized: r.is_authorized === 1,
      })),
    });
  } catch (err) { next(err); }
});

// Authorize one test at a price for a panel.
router.post('/panel-authorization/authorize', requirePermission('Panel'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const panelId = num(b.panelId);
    const testId = num(b.testId);
    const price = num(b.price);
    if (!panelId || !testId) return bad(res, 'Panel and test are required.');
    if (price === null || price < 0) return bad(res, 'Price must be 0 or more.');
    const [[p]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [panelId, labIdOf(req)]);
    if (!p) return bad(res, 'Panel not found for this lab.');
    const [[t]] = await pool.query('SELECT id FROM tests WHERE id = ?', [testId]);
    if (!t) return bad(res, 'Test not found.');
    await pool.query(
      `INSERT INTO panel_test_rates (panel_id, test_id, price, is_authorized) VALUES (?,?,?,1)
       ON DUPLICATE KEY UPDATE price = VALUES(price), is_authorized = 1`,
      [panelId, testId, price],
    );
    res.json({ message: 'Test authorized for this panel.' });
  } catch (err) { next(err); }
});

// Authorize All: every listed test (optionally filtered by q) at its shown
// price — the price sent per test, falling back to the catalog price.
router.post('/panel-authorization/authorize-all', requirePermission('Panel'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const panelId = num(b.panelId);
    if (!panelId) return bad(res, 'Select a panel first.');
    const [[p]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [panelId, labIdOf(req)]);
    if (!p) return bad(res, 'Panel not found for this lab.');
    const q = String(b.q || '').trim();
    const where = ['t.is_active = 1'];
    const params = [];
    if (q) { where.push('t.name LIKE ?'); params.push(`%${q}%`); }
    const [tests] = await pool.query(`SELECT t.id, t.price FROM tests t WHERE ${where.join(' AND ')}`, params);
    const priceById = new Map((Array.isArray(b.prices) ? b.prices : []).map((x) => [Number(x.testId), num(x.price)]));
    let count = 0;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const t of tests) {
        const price = priceById.get(t.id);
        await conn.query(
          `INSERT INTO panel_test_rates (panel_id, test_id, price, is_authorized) VALUES (?,?,?,1)
           ON DUPLICATE KEY UPDATE price = VALUES(price), is_authorized = 1`,
          [panelId, t.id, price !== null && price !== undefined && price >= 0 ? price : Number(t.price)],
        );
        count += 1;
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback().catch(() => {});
      throw e;
    } finally { conn.release(); }
    res.json({ message: `${count} test(s) authorized for this panel.`, count });
  } catch (err) { next(err); }
});

// Copy Rate List: copy one panel's authorized rates onto another panel.
router.post('/panel-authorization/copy-rate-list', requirePermission('Panel'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const fromId = num(b.fromPanelId);
    const toId = num(b.toPanelId);
    if (!fromId || !toId) return bad(res, 'Source and destination panels are required.');
    if (fromId === toId) return bad(res, 'Source and destination panels must be different.');
    for (const id of [fromId, toId]) {
      const [[p]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [id, labIdOf(req)]);
      if (!p) return bad(res, 'One of the panels was not found for this lab.');
    }
    const [rates] = await pool.query('SELECT test_id, price, is_authorized FROM panel_test_rates WHERE panel_id = ?', [fromId]);
    if (rates.length === 0) return bad(res, 'The source panel has no rate list to copy.');
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const r of rates) {
        await conn.query(
          `INSERT INTO panel_test_rates (panel_id, test_id, price, is_authorized) VALUES (?,?,?,?)
           ON DUPLICATE KEY UPDATE price = VALUES(price), is_authorized = VALUES(is_authorized)`,
          [toId, r.test_id, r.price, r.is_authorized],
        );
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback().catch(() => {});
      throw e;
    } finally { conn.release(); }
    res.json({ message: `${rates.length} rate(s) copied.`, count: rates.length });
  } catch (err) { next(err); }
});

// Delete Rate List: remove every rate for a panel.
router.delete('/panel-authorization/rate-list/:panelId', requirePermission('Panel'), async (req, res, next) => {
  try {
    const panelId = num(req.params.panelId);
    const [[p]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [panelId, labIdOf(req)]);
    if (!p) return notFound(res, 'Panel not found.');
    const [r] = await pool.query('DELETE FROM panel_test_rates WHERE panel_id = ?', [panelId]);
    res.json({ message: `Rate list deleted (${r.affectedRows} rate(s) removed).`, count: r.affectedRows });
  } catch (err) { next(err); }
});

// ---- test prices -----------------------------------------------------------
// GET /test-prices?q=&panelId=&page=&pageSize= — paginated, searchable,
// panel-aware (a panel's authorized price overrides the catalog price).
router.get('/test-prices', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const panelId = num(req.query.panelId);
    if (panelId) {
      const [[p]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [panelId, labIdOf(req)]);
      if (!p) return notFound(res, 'Panel not found.');
    }
    const pageSize = Math.min(100, Math.max(10, num(req.query.pageSize) || 50));
    const page = Math.max(1, num(req.query.page) || 1);
    const where = [];
    const params = [];
    if (q) { where.push('(t.name LIKE ? OR t.short_code LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const [[count]] = await pool.query(`SELECT COUNT(*) AS total FROM tests t ${whereSql}`, params);
    const [rows] = await pool.query(
      `SELECT t.id, t.name, t.container, t.price, t.specimen,
              ptr.price AS panel_price, ptr.is_authorized
       FROM tests t
       LEFT JOIN panel_test_rates ptr ON ptr.test_id = t.id AND ptr.panel_id = ?
       ${whereSql}
       ORDER BY t.name LIMIT ? OFFSET ?`,
      [panelId || 0, ...params, pageSize, (page - 1) * pageSize],
    );
    res.json({
      total: count.total,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(count.total / pageSize)),
      tests: rows.map((r) => ({
        id: r.id, name: r.name, container: r.container, specimen: r.specimen,
        price: money(r.price),
        panelPrice: r.panel_price === null ? null : money(r.panel_price),
        panelAuthorized: r.is_authorized === 1,
      })),
    });
  } catch (err) { next(err); }
});

// Update one test's catalog price (the §3.19 verified flow).
router.put('/test-prices/:id', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const price = num(req.body?.price);
    if (price === null || price < 0) return bad(res, 'Price must be 0 or more.');
    const [r] = await pool.query('UPDATE tests SET price = ? WHERE id = ?', [price, Number(req.params.id)]);
    if (r.affectedRows === 0) return notFound(res, 'Test not found.');
    res.json({ message: 'Test price updated successfully.', price });
  } catch (err) { next(err); }
});

// Export the price list as a real CSV file.
router.get('/test-prices/export', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const panelId = num(req.query.panelId);
    if (panelId) {
      const [[p]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [panelId, labIdOf(req)]);
      if (!p) return notFound(res, 'Panel not found.');
    }
    const where = [];
    const params = [];
    if (q) { where.push('(t.name LIKE ? OR t.short_code LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT t.name, t.container, t.price, ptr.price AS panel_price
       FROM tests t
       LEFT JOIN panel_test_rates ptr ON ptr.test_id = t.id AND ptr.panel_id = ?
       ${whereSql} ORDER BY t.name`,
      [panelId || 0, ...params],
    );
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = ['Test Name,Container,Price (PKR),Panel Price (PKR)'];
    for (const r of rows) lines.push([esc(r.name), esc(r.container), Number(r.price).toFixed(2), r.panel_price === null ? '' : Number(r.panel_price).toFixed(2)].join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="test-prices.csv"');
    res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
  } catch (err) { next(err); }
});

// ---- test setting ----------------------------------------------------------
// GET /test-setting?q=&department=&status=&page=&pageSize=
// GET /test-setting/:id — full detail incl. sub-tests + reference ranges
// POST /test-setting, PUT /test-setting/:id, sub-test CRUD.

const TEST_PATTERNS = ['Single', 'Collection', 'Elisa', 'PCR', 'Misc', 'XRay', 'Histo', 'Micro', 'Widal'];

function testDetailRow(r) {
  return {
    id: r.id, name: r.name, shortCode: r.short_code, reportHeading: r.report_heading,
    departmentId: r.department_id, department: r.department || null,
    price: money(r.price), specimen: r.specimen, container: r.container,
    pattern: r.pattern, dueHours: r.due_hours, isActive: r.is_active === 1,
    isSpecial: r.is_special === 1, isSemiSpecial: r.is_semi_special === 1,
    isOutSource: r.is_out_source === 1, resultTemplate: r.result_template,
    description: r.description, testOptions: r.test_options,
    refMin: r.ref_min === null ? null : Number(r.ref_min),
    refMax: r.ref_max === null ? null : Number(r.ref_max),
    refMinFemale: r.ref_min_female === null ? null : Number(r.ref_min_female),
    refMaxFemale: r.ref_max_female === null ? null : Number(r.ref_max_female),
    minCritical: r.min_critical === null ? null : Number(r.min_critical),
    maxCritical: r.max_critical === null ? null : Number(r.max_critical),
    refUnits: r.ref_units, printable: r.printable === 1,
  };
}

router.get('/test-setting', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const dept = String(req.query.department || '').trim();
    const status = String(req.query.status || '').trim();
    const pageSize = Math.min(100, Math.max(10, num(req.query.pageSize) || 50));
    const page = Math.max(1, num(req.query.page) || 1);
    const where = [];
    const params = [];
    if (q) { where.push('(t.name LIKE ? OR t.short_code LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    if (dept) { where.push('d.name = ?'); params.push(dept); }
    if (status === 'active') where.push('t.is_active = 1');
    if (status === 'inactive') where.push('t.is_active = 0');
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const [[count]] = await pool.query(
      `SELECT COUNT(*) AS total FROM tests t LEFT JOIN departments d ON d.id = t.department_id ${whereSql}`, params,
    );
    const [rows] = await pool.query(
      `SELECT t.*, d.name AS department FROM tests t LEFT JOIN departments d ON d.id = t.department_id
       ${whereSql} ORDER BY t.name LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    const [depts] = await pool.query('SELECT id, name FROM departments ORDER BY name');
    res.json({
      total: count.total, page, pageSize,
      pages: Math.max(1, Math.ceil(count.total / pageSize)),
      departments: depts,
      tests: rows.map(testDetailRow),
    });
  } catch (err) { next(err); }
});

router.get('/test-setting/:id', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [[row]] = await pool.query(
      'SELECT t.*, d.name AS department FROM tests t LEFT JOIN departments d ON d.id = t.department_id WHERE t.id = ?',
      [Number(req.params.id)],
    );
    if (!row) return notFound(res, 'Test not found.');
    const [subs] = await pool.query(
      `SELECT id, taid, name, units, ref_min, ref_max, ref_min_female, ref_max_female,
              min_critical, max_critical, printable, printable_range, display_number
       FROM sub_tests WHERE test_id = ? ORDER BY display_number`,
      [row.id],
    );
    const [depts] = await pool.query('SELECT id, name FROM departments ORDER BY name');
    res.json({
      test: testDetailRow(row),
      departments: depts,
      subTests: subs.map((s) => ({
        id: s.id, taid: s.taid, name: s.name, units: s.units,
        refMin: s.ref_min === null ? null : Number(s.ref_min),
        refMax: s.ref_max === null ? null : Number(s.ref_max),
        refMinFemale: s.ref_min_female === null ? null : Number(s.ref_min_female),
        refMaxFemale: s.ref_max_female === null ? null : Number(s.ref_max_female),
        minCritical: s.min_critical === null ? null : Number(s.min_critical),
        maxCritical: s.max_critical === null ? null : Number(s.max_critical),
        printable: s.printable === 1, printableRange: s.printable_range || null, displayNumber: s.display_number,
      })),
    });
  } catch (err) { next(err); }
});

function validateTestBody(b) {
  const errors = [];
  if (!b.name || !String(b.name).trim()) errors.push('Test Name is required.');
  const price = num(b.price);
  if (price === null || price < 0) errors.push('Charges are required and must be 0 or more.');
  if (b.pattern && !TEST_PATTERNS.includes(b.pattern)) errors.push(`Pattern must be one of: ${TEST_PATTERNS.join(', ')}.`);
  if (b.resultTemplate !== undefined && ![1, 2, '1', '2'].includes(b.resultTemplate)) errors.push('Result Template must be 1 (Standard) or 2 (Range Chart).');
  return { errors, price };
}

async function saveTest(conn, b, existingId) {
  const { price } = validateTestBody(b);
  let departmentId = null;
  if (b.departmentId) {
    const [[d]] = await conn.query('SELECT id FROM departments WHERE id = ?', [num(b.departmentId)]);
    if (!d) throw Object.assign(new Error('Department not found.'), { status: 400 });
    departmentId = d.id;
  } else if (b.department) {
    const [[d]] = await conn.query('SELECT id FROM departments WHERE name = ?', [String(b.department).trim()]);
    if (!d) throw Object.assign(new Error(`Department "${b.department}" does not exist.`), { status: 400 });
    departmentId = d.id;
  }
  const fields = {
    department_id: departmentId,
    name: String(b.name).trim(),
    short_code: b.shortCode ? String(b.shortCode).trim() : null,
    report_heading: b.reportHeading ? String(b.reportHeading).trim() : null,
    price,
    specimen: b.specimen || null,
    container: b.container || null,
    pattern: b.pattern || 'Single',
    due_hours: b.dueHours === undefined || b.dueHours === null || b.dueHours === '' ? null : (num(b.dueHours) === null ? null : Math.trunc(num(b.dueHours))),
    is_active: b.isActive === false ? 0 : 1,
    is_special: b.isSpecial ? 1 : 0,
    is_semi_special: b.isSemiSpecial ? 1 : 0,
    is_out_source: b.isOutSource ? 1 : 0,
    result_template: Number(b.resultTemplate) === 2 ? 2 : 1,
    description: b.description || null,
    test_options: b.testOptions || null,
    ref_min: num(b.refMin),
    ref_max: num(b.refMax),
    ref_min_female: num(b.refMinFemale),
    ref_max_female: num(b.refMaxFemale),
    min_critical: num(b.minCritical),
    max_critical: num(b.maxCritical),
    ref_units: b.refUnits || null,
    printable: b.printable === false ? 0 : 1,
  };
  if (existingId) {
    await conn.query('UPDATE tests SET ? WHERE id = ?', [fields, existingId]);
    return existingId;
  }
  const [ins] = await conn.query('INSERT INTO tests SET ?', [fields]);
  return ins.insertId;
}

router.post('/test-setting', requirePermission('Test Setting'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { errors } = validateTestBody(req.body || {});
    if (errors.length > 0) return bad(res, errors.join(' '));
    await conn.beginTransaction();
    let testId;
    try {
      testId = await saveTest(conn, req.body || {}, null);
    } catch (err) {
      await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY') return bad(res, `A test named "${String(req.body.name).trim()}" already exists.`);
      if (err.status === 400) return bad(res, err.message);
      throw err;
    }
    await conn.commit();
    res.status(201).json({ message: 'Test saved successfully.', id: testId });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

router.put('/test-setting/:id', requirePermission('Test Setting'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const [[existing]] = await pool.query('SELECT id FROM tests WHERE id = ?', [id]);
    if (!existing) return notFound(res, 'Test not found.');
    const { errors } = validateTestBody(req.body || {});
    if (errors.length > 0) return bad(res, errors.join(' '));
    await conn.beginTransaction();
    try {
      await saveTest(conn, req.body || {}, id);
    } catch (err) {
      await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY') return bad(res, `A test named "${String(req.body.name).trim()}" already exists.`);
      if (err.status === 400) return bad(res, err.message);
      throw err;
    }
    await conn.commit();
    res.json({ message: 'Test saved successfully.', id });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

// Toggle a test Active on/off (the table's ACTIVE toggle).
router.put('/test-setting/:id/active', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [r] = await pool.query('UPDATE tests SET is_active = ? WHERE id = ?', [req.body?.isActive ? 1 : 0, Number(req.params.id)]);
    if (r.affectedRows === 0) return notFound(res, 'Test not found.');
    res.json({ message: 'Test status updated successfully.' });
  } catch (err) { next(err); }
});

// Sub-tests (parameters) of a Collection test — add / edit / remove.
// A new sub-test takes the next free display number and a fresh taid.
router.post('/test-setting/:id/sub-tests', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const testId = Number(req.params.id);
    const b = req.body || {};
    const [[test]] = await pool.query('SELECT id, pattern FROM tests WHERE id = ?', [testId]);
    if (!test) return notFound(res, 'Test not found.');
    if (!b.name || !String(b.name).trim()) return bad(res, 'Parameter name is required.');
    const [[maxDisp]] = await pool.query('SELECT MAX(display_number) AS m FROM sub_tests WHERE test_id = ?', [testId]);
    const [[maxTaid]] = await pool.query('SELECT MAX(taid) AS m FROM sub_tests');
    let displayNumber = num(b.displayNumber);
    if (displayNumber === null) displayNumber = (Number(maxDisp?.m) || 0) + 1;
    if (displayNumber <= 0) return bad(res, 'Display number must be greater than 0.');
    const [[dup]] = await pool.query('SELECT id, name FROM sub_tests WHERE test_id = ? AND display_number = ?', [testId, displayNumber]);
    if (dup) return bad(res, `Display number ${displayNumber} is already used by "${dup.name}" in this test. Choose a unique display number.`);
    const taid = (Number(maxTaid?.m) || 28590) + 1;
    const [ins] = await pool.query(
      `INSERT INTO sub_tests (test_id, taid, name, units, ref_min, ref_max, ref_min_female, ref_max_female,
         min_critical, max_critical, printable, display_number)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [testId, taid, String(b.name).trim(), b.units || null, num(b.refMin), num(b.refMax),
       num(b.refMinFemale), num(b.refMaxFemale), num(b.minCritical), num(b.maxCritical),
       b.printable === false ? 0 : 1, displayNumber],
    );
    res.status(201).json({ message: 'Parameter added successfully.', id: ins.insertId, taid, displayNumber });
  } catch (err) { next(err); }
});

router.put('/test-setting/:testId/sub-tests/:subId', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const [[sub]] = await pool.query('SELECT id, test_id FROM sub_tests WHERE id = ? AND test_id = ?', [Number(req.params.subId), Number(req.params.testId)]);
    if (!sub) return notFound(res, 'Parameter not found.');
    if (b.displayNumber !== undefined) {
      const dn = num(b.displayNumber);
      if (dn === null || dn <= 0) return bad(res, 'Display number must be greater than 0.');
      const [[dup]] = await pool.query(
        'SELECT id, name FROM sub_tests WHERE test_id = ? AND display_number = ? AND id <> ?',
        [sub.test_id, dn, sub.id],
      );
      if (dup) return bad(res, `Display number ${dn} is already used by "${dup.name}" in this test. Choose a unique display number.`);
    }
    const fields = [];
    const params = [];
    if (b.name !== undefined) {
      const trimmedName = String(b.name).trim();
      if (!trimmedName) return bad(res, 'Parameter name is required.');
      fields.push('name = ?');
      params.push(trimmedName);
    }
    if (b.units !== undefined) { fields.push('units = ?'); params.push(b.units || null); }
    if (b.refMin !== undefined) { fields.push('ref_min = ?'); params.push(num(b.refMin)); }
    if (b.refMax !== undefined) { fields.push('ref_max = ?'); params.push(num(b.refMax)); }
    if (b.refMinFemale !== undefined) { fields.push('ref_min_female = ?'); params.push(num(b.refMinFemale)); }
    if (b.refMaxFemale !== undefined) { fields.push('ref_max_female = ?'); params.push(num(b.refMaxFemale)); }
    if (b.minCritical !== undefined) { fields.push('min_critical = ?'); params.push(num(b.minCritical)); }
    if (b.maxCritical !== undefined) { fields.push('max_critical = ?'); params.push(num(b.maxCritical)); }
    if (b.printable !== undefined) { fields.push('printable = ?'); params.push(b.printable ? 1 : 0); }
    if (b.displayNumber !== undefined) { fields.push('display_number = ?'); params.push(num(b.displayNumber)); }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(sub.id);
    await pool.query(`UPDATE sub_tests SET ${fields.join(', ')} WHERE id = ?`, params);
    res.json({ message: 'Parameter updated successfully.' });
  } catch (err) { next(err); }
});

router.delete('/test-setting/:testId/sub-tests/:subId', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM sub_tests WHERE id = ? AND test_id = ?', [Number(req.params.subId), Number(req.params.testId)]);
    if (r.affectedRows === 0) return notFound(res, 'Parameter not found.');
    res.json({ message: 'Parameter deleted successfully.' });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED') {
      return bad(res, 'This parameter is used by saved results or formulas and cannot be deleted.');
    }
    next(err);
  }
});

// ---- test packages ---------------------------------------------------------

router.get('/test-packages', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const where = ['tp.lab_id = ?'];
    const params = [labIdOf(req)];
    if (q) { where.push('(tp.name LIKE ? OR tp.search_code LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    const [rows] = await pool.query(
      `SELECT tp.id, tp.name, tp.search_code, tp.is_active,
              COUNT(pt.test_id) AS test_count,
              COALESCE(SUM(COALESCE(pt.price, t.price)), 0) AS total_price
       FROM test_packages tp
       LEFT JOIN package_tests pt ON pt.package_id = tp.id
       LEFT JOIN tests t ON t.id = pt.test_id
       WHERE ${where.join(' AND ')} GROUP BY tp.id ORDER BY tp.name`,
      params,
    );
    res.json({
      packages: rows.map((r) => ({
        id: r.id, name: r.name, searchCode: r.search_code, isActive: r.is_active === 1,
        testCount: Number(r.test_count), totalPrice: money(r.total_price),
      })),
    });
  } catch (err) { next(err); }
});

router.get('/test-packages/:id', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [[pkg]] = await pool.query('SELECT id, name, search_code, is_active FROM test_packages WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (!pkg) return notFound(res, 'Package not found.');
    const [tests] = await pool.query(
      `SELECT t.id, t.name, t.price, pt.price AS package_price
       FROM package_tests pt JOIN tests t ON t.id = pt.test_id WHERE pt.package_id = ? ORDER BY t.name`,
      [pkg.id],
    );
    res.json({
      package: { id: pkg.id, name: pkg.name, searchCode: pkg.search_code, isActive: pkg.is_active === 1 },
      tests: tests.map((t) => ({ id: t.id, name: t.name, price: money(t.price), packagePrice: t.package_price === null ? null : money(t.package_price) })),
    });
  } catch (err) { next(err); }
});

async function savePackage(conn, labId, b, existingId) {
  if (!b.name || !String(b.name).trim()) throw Object.assign(new Error('Package Name is required.'), { status: 400 });
  const testIds = [...new Set((Array.isArray(b.tests) ? b.tests : []).map((t) => Number(t.testId || t.id)).filter(Boolean))];
  if (testIds.length > 0) {
    const [found] = await conn.query(`SELECT id FROM tests WHERE id IN (${testIds.map(() => '?').join(',')})`, testIds);
    if (found.length !== testIds.length) throw Object.assign(new Error('One or more selected tests do not exist.'), { status: 400 });
  }
  const priceById = new Map((Array.isArray(b.tests) ? b.tests : []).map((t) => [Number(t.testId || t.id), num(t.price)]));
  let pkgId = existingId;
  if (existingId) {
    await conn.query('UPDATE test_packages SET name = ?, search_code = ?, is_active = ? WHERE id = ? AND lab_id = ?',
      [String(b.name).trim(), b.searchCode || null, b.isActive === false ? 0 : 1, existingId, labId]);
    await conn.query('DELETE FROM package_tests WHERE package_id = ?', [existingId]);
  } else {
    const [ins] = await conn.query('INSERT INTO test_packages (lab_id, name, search_code, is_active) VALUES (?,?,?,?)',
      [labId, String(b.name).trim(), b.searchCode || null, b.isActive === false ? 0 : 1]);
    pkgId = ins.insertId;
  }
  for (const testId of testIds) {
    const p = priceById.get(testId);
    await conn.query('INSERT INTO package_tests (package_id, test_id, price) VALUES (?,?,?)', [pkgId, testId, p === null || p === undefined ? null : p]);
  }
  return pkgId;
}

router.post('/test-packages', requirePermission('Test Setting'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let id;
    try { id = await savePackage(conn, labIdOf(req), req.body || {}, null); }
    catch (err) { await conn.rollback(); if (err.status === 400) return bad(res, err.message); throw err; }
    await conn.commit();
    res.status(201).json({ message: 'Package saved successfully.', id });
  } catch (err) { await conn.rollback().catch(() => {}); next(err); } finally { conn.release(); }
});

router.put('/test-packages/:id', requirePermission('Test Setting'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const [[existing]] = await pool.query('SELECT id FROM test_packages WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (!existing) return notFound(res, 'Package not found.');
    await conn.beginTransaction();
    try { await savePackage(conn, labIdOf(req), req.body || {}, existing.id); }
    catch (err) { await conn.rollback(); if (err.status === 400) return bad(res, err.message); throw err; }
    await conn.commit();
    res.json({ message: 'Package saved successfully.', id: existing.id });
  } catch (err) { await conn.rollback().catch(() => {}); next(err); } finally { conn.release(); }
});

router.delete('/test-packages/:id', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM test_packages WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Package not found.');
    res.json({ message: 'Package deleted successfully.' });
  } catch (err) { next(err); }
});

// ---- test sequence ---------------------------------------------------------
// GET /test-sequence?testId= — sub-tests in display order.
// PUT /test-sequence/:subTestId — change one display number; duplicates
// are rejected with a clear message (the original shipped duplicates
// 13 and 15; the UNIQUE(test_id, display_number) constraint plus this
// check make them impossible here).

router.get('/test-sequence', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [collectionTests] = await pool.query(
      "SELECT id, name FROM tests WHERE pattern = 'Collection' AND is_active = 1 ORDER BY name",
    );
    const testId = num(req.query.testId);
    let subTests = [];
    if (testId) {
      const [[t]] = await pool.query("SELECT id, name FROM tests WHERE id = ? AND pattern = 'Collection'", [testId]);
      if (!t) return bad(res, 'Select a collection test.');
      const [rows] = await pool.query(
        'SELECT id, taid, name, display_number FROM sub_tests WHERE test_id = ? ORDER BY display_number',
        [testId],
      );
      subTests = rows.map((r) => ({ id: r.id, taid: r.taid, name: r.name, displayNumber: r.display_number }));
    }
    res.json({ collectionTests, subTests });
  } catch (err) { next(err); }
});

router.put('/test-sequence/:subTestId', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const displayNumber = num(req.body?.displayNumber);
    if (displayNumber === null || displayNumber <= 0) return bad(res, 'Display number must be greater than 0.');
    const [[sub]] = await pool.query('SELECT id, test_id, name, display_number FROM sub_tests WHERE id = ?', [Number(req.params.subTestId)]);
    if (!sub) return notFound(res, 'Sub-test not found.');
    const [[dup]] = await pool.query(
      'SELECT id, name FROM sub_tests WHERE test_id = ? AND display_number = ? AND id <> ?',
      [sub.test_id, displayNumber, sub.id],
    );
    if (dup) {
      return bad(res, `Display number ${displayNumber} is already used by "${dup.name}" in this test. Display numbers must be unique — choose another number.`);
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('UPDATE sub_tests SET display_number = ? WHERE id = ?', [displayNumber, sub.id]);
      await conn.query(
        'INSERT INTO test_sequence_history (test_id, sub_test_id, old_display_number, new_display_number, changed_by) VALUES (?,?,?,?,?)',
        [sub.test_id, sub.id, sub.display_number, displayNumber, req.user.id],
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY') {
        return bad(res, `Display number ${displayNumber} is already used in this test. Display numbers must be unique — choose another number.`);
      }
      throw err;
    } finally { conn.release(); }
    res.json({ message: 'Display order updated successfully.' });
  } catch (err) { next(err); }
});

// ---- formulas --------------------------------------------------------------
// GET /formulas?testId= — collection tests + formulas for the chosen one.
// POST /formulas — validate by evaluating with dummy values, then save.
// DELETE /formulas/:id. POST /formulas/evaluate — dry-run evaluation.

router.get('/formulas', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [collectionTests] = await pool.query(
      "SELECT id, name FROM tests WHERE pattern = 'Collection' AND is_active = 1 ORDER BY name",
    );
    const testId = num(req.query.testId);
    let parameters = [];
    let formulas = [];
    if (testId) {
      const [[t]] = await pool.query("SELECT id, name FROM tests WHERE id = ? AND pattern = 'Collection'", [testId]);
      if (!t) return bad(res, 'Select a collection test.');
      const [subs] = await pool.query(
        'SELECT id, taid, name, display_number FROM sub_tests WHERE test_id = ? ORDER BY display_number', [testId],
      );
      parameters = subs.map((s) => ({ id: s.id, taid: s.taid, name: s.name, displayNumber: s.display_number }));
      const [rows] = await pool.query(
        `SELECT f.id, f.formula_text, f.round_decimals,
                f.result_sub_test_id, f.invoke_on_sub_test_id,
                rs.name AS result_name, rs.taid AS result_taid,
                iv.name AS invoke_name, iv.taid AS invoke_taid
         FROM formulas f
         JOIN sub_tests rs ON rs.id = f.result_sub_test_id
         LEFT JOIN sub_tests iv ON iv.id = f.invoke_on_sub_test_id
         WHERE f.test_id = ? ORDER BY f.id`,
        [testId],
      );
      formulas = rows.map((r) => ({
        id: r.id, formulaText: r.formula_text, roundDecimals: r.round_decimals,
        resultSubTestId: r.result_sub_test_id, resultName: r.result_name, resultTaid: r.result_taid,
        invokeOnSubTestId: r.invoke_on_sub_test_id, invokeName: r.invoke_name, invokeTaid: r.invoke_taid,
      }));
    }
    res.json({ collectionTests, parameters, formulas });
  } catch (err) { next(err); }
});

router.post('/formulas', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const testId = num(b.testId);
    const resultId = num(b.resultSubTestId);
    const invokeId = b.invokeOnSubTestId === undefined || b.invokeOnSubTestId === null ? null : num(b.invokeOnSubTestId);
    if (!testId || !resultId) return bad(res, 'Collection test and result parameter are required.');
    if (!b.formulaText || !String(b.formulaText).trim()) return bad(res, 'Formula is required.');
    const [[test]] = await pool.query("SELECT id FROM tests WHERE id = ? AND pattern = 'Collection'", [testId]);
    if (!test) return bad(res, 'Collection test not found.');
    for (const [label, id] of [['Result parameter', resultId], ['Invoke parameter', invokeId]]) {
      if (!id) continue;
      const [[s]] = await pool.query('SELECT id FROM sub_tests WHERE id = ? AND test_id = ?', [id, testId]);
      if (!s) return bad(res, `${label} does not belong to this collection test.`);
    }
    // Validate the formula by evaluating it with dummy values (1 for every
    // referenced parameter, age 30, sex male) — a bad formula is rejected
    // here, never stored.
    const dummy = { age: 30, sex: 'male' };
    const { extractTokens } = require('../lib/formulas');
    for (const token of extractTokens(String(b.formulaText))) {
      if (/^\d+$/.test(token)) dummy[token] = 1;
    }
    try {
      evaluateFormula(String(b.formulaText), dummy);
    } catch (err) {
      return bad(res, `Formula is not valid: ${err.message}`);
    }
    const roundDecimals = b.roundDecimals === undefined ? 1 : Math.max(0, Math.min(6, Math.trunc(num(b.roundDecimals) ?? 1)));
    const [ins] = await pool.query(
      'INSERT INTO formulas (test_id, result_sub_test_id, formula_text, round_decimals, invoke_on_sub_test_id) VALUES (?,?,?,?,?)',
      [testId, resultId, String(b.formulaText).trim(), roundDecimals, invokeId],
    );
    res.status(201).json({ message: 'Formula saved successfully.', id: ins.insertId });
  } catch (err) { next(err); }
});

router.delete('/formulas/:id', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [r] = await pool.query(
      `DELETE f FROM formulas f JOIN tests t ON t.id = f.test_id WHERE f.id = ?`,
      [Number(req.params.id)],
    );
    if (r.affectedRows === 0) return notFound(res, 'Formula not found.');
    res.json({ message: 'Formula deleted successfully.' });
  } catch (err) { next(err); }
});

// Dry-run: evaluate a formula text against supplied parameter values.
router.post('/formulas/evaluate', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const values = {};
    if (b.values && typeof b.values === 'object') {
      for (const [k, v] of Object.entries(b.values)) values[k] = v;
    }
    if (b.age !== undefined) values.age = b.age;
    if (b.sex !== undefined) values.sex = b.sex;
    const raw = evaluateFormula(String(b.formulaText || ''), values);
    const result = roundTo(raw, b.roundDecimals === undefined ? 1 : b.roundDecimals);
    res.json({ result });
  } catch (err) {
    return bad(res, err.message);
  }
});

// Evaluate + store derived values for one case-test after a result was
// entered. Called from the results-save endpoint (clinical.js), not from
// the browser directly. Returns the derived values that were stored.
async function applyFormulas(conn, caseTestId, testId, patientAge, patientSex) {
  const [formulas] = await conn.query(
    'SELECT id, result_sub_test_id, formula_text, round_decimals, invoke_on_sub_test_id FROM formulas WHERE test_id = ?',
    [testId],
  );
  if (formulas.length === 0) return [];
  const [saved] = await conn.query(
    `SELECT r.sub_test_id, r.result_value, st.taid
     FROM case_results r JOIN sub_tests st ON st.id = r.sub_test_id
     WHERE r.case_test_id = ?`, [caseTestId],
  );
  const values = { age: patientAge, sex: patientSex };
  const bySubId = new Map();
  for (const r of saved) {
    values[String(r.taid)] = r.result_value;
    bySubId.set(r.sub_test_id, r.result_value);
  }
  const derived = [];
  for (const f of formulas) {
    // A formula fires when its invoke parameter has a value (or when it
    // has no invoke parameter — then it fires on any result save).
    if (f.invoke_on_sub_test_id && !bySubId.has(f.invoke_on_sub_test_id)) continue;
    let raw;
    try { raw = evaluateFormula(f.formula_text, values); }
    catch { continue; } // missing inputs: leave the derived value unset
    const value = roundTo(raw, f.round_decimals);
    const [[sub]] = await conn.query('SELECT ref_min, ref_max, min_critical, max_critical FROM sub_tests WHERE id = ?', [f.result_sub_test_id]);
    const flag = computeFlag(value, sub);
    const [[existingRes]] = await conn.query(
      'SELECT id FROM case_results WHERE case_test_id = ? AND sub_test_id = ?',
      [caseTestId, f.result_sub_test_id],
    );
    const [resIns] = await conn.query(
      `INSERT INTO case_results (case_test_id, sub_test_id, result_value, flag)
       VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE result_value = VALUES(result_value), flag = VALUES(flag)`,
      [caseTestId, f.result_sub_test_id, String(value), flag],
    );
    await writeOutbox(conn, 'case_results', existingRes ? existingRes.id : resIns.insertId, existingRes ? 'UPDATE' : 'INSERT', {
      case_test_id: caseTestId,
      sub_test_id: f.result_sub_test_id,
      result_value: String(value),
    });
    values[String((await conn.query('SELECT taid FROM sub_tests WHERE id = ?', [f.result_sub_test_id]))[0][0]?.taid)] = value;
    derived.push({ formulaId: f.id, subTestId: f.result_sub_test_id, value: String(value), flag });
  }
  return derived;
}

function computeFlag(value, sub) {
  const v = Number(value);
  if (!Number.isFinite(v) || !sub) return '';
  if (sub.min_critical !== null && sub.min_critical !== undefined && v < Number(sub.min_critical)) return 'CRITICAL_LOW';
  if (sub.max_critical !== null && sub.max_critical !== undefined && v > Number(sub.max_critical)) return 'CRITICAL_HIGH';
  if (sub.ref_min !== null && sub.ref_min !== undefined && v < Number(sub.ref_min)) return 'LOW';
  if (sub.ref_max !== null && sub.ref_max !== undefined && v > Number(sub.ref_max)) return 'HIGH';
  return '';
}

// ---- out source labs -------------------------------------------------------

router.get('/outsource-labs', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT id, name, is_active FROM outsource_labs WHERE lab_id = ? ORDER BY id', [labIdOf(req)]);
    res.json({ labs: rows.map((r) => ({ ...r, isActive: r.is_active === 1 })) });
  } catch (err) { next(err); }
});

router.post('/outsource-labs', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    if (!req.body?.name || !String(req.body.name).trim()) return bad(res, 'Lab Name is required.');
    const [ins] = await pool.query('INSERT INTO outsource_labs (lab_id, name) VALUES (?,?)', [labIdOf(req), String(req.body.name).trim()]);
    res.status(201).json({ id: ins.insertId, name: String(req.body.name).trim(), isActive: true });
  } catch (err) { next(err); }
});

router.put('/outsource-labs/:id', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    if (req.body?.name !== undefined && !String(req.body.name).trim()) return bad(res, 'Lab Name is required.');
    const fields = [];
    const params = [];
    if (req.body?.name !== undefined) { fields.push('name = ?'); params.push(String(req.body.name).trim()); }
    if (req.body?.isActive !== undefined) { fields.push('is_active = ?'); params.push(req.body.isActive ? 1 : 0); }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(Number(req.params.id), labIdOf(req));
    const [r] = await pool.query(`UPDATE outsource_labs SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
    if (r.affectedRows === 0) return notFound(res, 'Out source lab not found.');
    res.json({ message: 'Out source lab updated successfully.' });
  } catch (err) { next(err); }
});

router.delete('/outsource-labs/:id', requirePermission('Test Setting'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM outsource_labs WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Out source lab not found.');
    res.json({ message: 'Out source lab deleted successfully.' });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED') {
      return bad(res, 'This lab is used by existing cases and cannot be deleted.');
    }
    next(err);
  }
});

// ---- signatures ------------------------------------------------------------
// Uploads: PNG/JPG, max 2 MB, stored under backend/uploads/signatures/
// and served at /uploads/signatures/<file>.
const uploadsRoot = path.join(__dirname, '..', '..', 'uploads');
const signatureDir = path.join(uploadsRoot, 'signatures');
const logoDir = path.join(uploadsRoot, 'logos');
fs.mkdirSync(signatureDir, { recursive: true });
fs.mkdirSync(logoDir, { recursive: true });

const imageFilter = (req, file, cb) => {
  if (['image/png', 'image/jpeg', 'image/jpg'].includes(file.mimetype)) return cb(null, true);
  return cb(new Error('Only PNG and JPG images are allowed.'));
};
const signatureUpload = multer({
  storage: multer.diskStorage({
    destination: signatureDir,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() === '.png' ? '.png' : '.jpg';
      cb(null, `sig-${req.user.lab_id}-${req.params.slot}-${Date.now()}${ext}`);
    },
  }),
  fileFilter: imageFilter,
  limits: { fileSize: 2 * 1024 * 1024 },
});
const logoUpload = multer({
  storage: multer.diskStorage({
    destination: logoDir,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() === '.png' ? '.png' : '.jpg';
      cb(null, `logo-${req.user.lab_id}-${Date.now()}${ext}`);
    },
  }),
  fileFilter: imageFilter,
  limits: { fileSize: 2 * 1024 * 1024 },
});

function signaturePublic(row) {
  return {
    slotNumber: row.slot_number,
    doctorName: row.doctor_name,
    qualifications: row.qualifications,
    role: row.role,
    isActive: row.is_active === 1,
    positionInReport: row.position_in_report,
    signatureImageUrl: row.signature_image_path ? `/uploads/${row.signature_image_path}` : null,
  };
}

router.get('/signatures', requirePermission('Signature'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT slot_number, doctor_name, qualifications, role, is_active, position_in_report, signature_image_path FROM signatures WHERE lab_id = ? ORDER BY slot_number',
      [labIdOf(req)],
    );
    const bySlot = new Map(rows.map((r) => [r.slot_number, signaturePublic(r)]));
    const signatures = [];
    for (let slot = 1; slot <= 8; slot += 1) {
      signatures.push(
        bySlot.get(slot) || {
          slotNumber: slot,
          doctorName: null,
          qualifications: null,
          role: null,
          isActive: false,
          positionInReport: 'Left',
          signatureImageUrl: null,
        },
      );
    }
    res.json({ signatures });
  } catch (err) { next(err); }
});

router.put('/signatures/:slot', requirePermission('Signature'), async (req, res, next) => {
  try {
    const slot = Number(req.params.slot);
    if (!Number.isInteger(slot) || slot < 1 || slot > 8) return bad(res, 'Doctor slot must be 1–8.');
    const b = req.body || {};
    if (b.positionInReport && !['Left', 'Center', 'Right'].includes(b.positionInReport)) {
      return bad(res, 'Position In Report must be Left, Center or Right.');
    }
    await pool.query(
      `INSERT INTO signatures (lab_id, slot_number, doctor_name, qualifications, role, is_active, position_in_report)
       VALUES (?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE doctor_name = VALUES(doctor_name), qualifications = VALUES(qualifications),
         role = VALUES(role), is_active = VALUES(is_active), position_in_report = VALUES(position_in_report)`,
      [labIdOf(req), slot, b.doctorName || null, b.qualifications || null, b.role || null,
       b.isActive ? 1 : 0, b.positionInReport || 'Left'],
    );
    const [[row]] = await pool.query(
      'SELECT slot_number, doctor_name, qualifications, role, is_active, position_in_report, signature_image_path FROM signatures WHERE lab_id = ? AND slot_number = ?',
      [labIdOf(req), slot],
    );
    res.json({ message: 'Signature saved successfully.', signature: signaturePublic(row) });
  } catch (err) { next(err); }
});

router.post('/signatures/:slot/upload', requirePermission('Signature'), (req, res, next) => {
  const slot = Number(req.params.slot);
  if (!Number.isInteger(slot) || slot < 1 || slot > 8) return bad(res, 'Doctor slot must be 1–8.');
  signatureUpload.single('signature')(req, res, async (err) => {
    if (err) return bad(res, err.message || 'Image upload failed. PNG/JPG up to 2 MB.');
    try {
      if (!req.file) return bad(res, 'Choose a PNG or JPG signature image (max 2 MB).');
      const relPath = `signatures/${req.file.filename}`;
      await pool.query(
        `INSERT INTO signatures (lab_id, slot_number, signature_image_path) VALUES (?,?,?)
         ON DUPLICATE KEY UPDATE signature_image_path = VALUES(signature_image_path)`,
        [labIdOf(req), slot, relPath],
      );
      res.json({ message: 'Signature image uploaded successfully.', signatureImageUrl: `/uploads/${relPath}` });
    } catch (e) { next(e); }
  });
});

// ---- lab setting (full, all three tabs) ------------------------------------
// GET returns the whole labs row (no secrets in it). PUT accepts any
// subset of the whitelisted fields; unknown fields are ignored.
const LAB_FIELDS = {
  name: 'string', slogan: 'string', email: 'string', phone: 'string', website: 'string',
  address: 'string', timing: 'string', print_footer: 'string',
  result_whatsapp_enable: 'bool', reception_whatsapp_enable: 'bool',
  skip_verification: 'bool', same_day_report_hours: 'int',
  operator_discount_limit: 'number', allow_print_with_balance: 'bool',
  send_message_to_owner: 'bool', send_message_to_consultant: 'bool',
  welcome_message: 'string', report_ready_message: 'string',
  default_slip_template: 'int', default_report_template: 'int',
  show_header: 'bool', show_footer: 'bool', show_signature: 'bool',
  show_contact_info: 'bool',
  margin_top: 'number', margin_bottom: 'number', margin_left: 'number', margin_right: 'number',
  header_height: 'number', footer_height: 'number',
  report_font: 'string', report_font_size: 'int',
  print_with_balance: 'bool', show_barcode: 'bool',
  default_panel_id: 'intnull', thermal_slip: 'bool', enable_phlebotomy: 'bool',
};

function labPublic(row) {
  if (!row) return null;
  return {
    id: row.id, name: row.name, slogan: row.slogan, email: row.email, phone: row.phone,
    website: row.website, address: row.address, timing: row.timing, printFooter: row.print_footer,
    logoUrl: row.logo_path ? `/uploads/${row.logo_path}` : null,
    resultWhatsappEnable: row.result_whatsapp_enable === 1,
    receptionWhatsappEnable: row.reception_whatsapp_enable === 1,
    skipVerification: row.skip_verification === 1,
    sameDayReportHours: row.same_day_report_hours,
    operatorDiscountLimit: row.operator_discount_limit === null ? null : Number(row.operator_discount_limit),
    allowPrintWithBalance: row.allow_print_with_balance === 1,
    sendMessageToOwner: row.send_message_to_owner === 1,
    sendMessageToConsultant: row.send_message_to_consultant === 1,
    welcomeMessage: row.welcome_message, reportReadyMessage: row.report_ready_message,
    defaultSlipTemplate: row.default_slip_template, defaultReportTemplate: row.default_report_template,
    showHeader: row.show_header === 1, showFooter: row.show_footer === 1,
    showSignature: row.show_signature === 1, showContactInfo: row.show_contact_info === 1,
    marginTop: row.margin_top === null ? null : Number(row.margin_top),
    marginBottom: row.margin_bottom === null ? null : Number(row.margin_bottom),
    marginLeft: row.margin_left === null ? null : Number(row.margin_left),
    marginRight: row.margin_right === null ? null : Number(row.margin_right),
    headerHeight: row.header_height === null ? null : Number(row.header_height),
    footerHeight: row.footer_height === null ? null : Number(row.footer_height),
    reportFont: row.report_font, reportFontSize: row.report_font_size,
    printWithBalance: row.print_with_balance === 1,
    showBarcode: row.show_barcode === 1,
    thermalSlip: row.thermal_slip === 1,
    enablePhlebotomy: row.enable_phlebotomy === 1,
    defaultPanelId: row.default_panel_id,
  };
}

router.get('/lab-settings/full', requirePermission('Lab Setting'), async (req, res, next) => {
  try {
    const [[row]] = await pool.query('SELECT * FROM labs WHERE id = ?', [labIdOf(req)]);
    if (!row) return notFound(res, 'Lab not found.');
    res.json(labPublic(row));
  } catch (err) { next(err); }
});

router.put('/lab-settings/full', requirePermission('Lab Setting'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const fields = [];
    const params = [];
    for (const [key, kind] of Object.entries(LAB_FIELDS)) {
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
          const [[p]] = await pool.query('SELECT id FROM panels WHERE id = ? AND lab_id = ?', [n, labIdOf(req)]);
          if (!p) return bad(res, 'Default panel not found for this lab.');
        }
        fields.push(`${key} = ?`); params.push(n);
      } else if (kind === 'number') {
        const n = num(v);
        if (n === null || n < 0) return bad(res, `${key} must be 0 or more.`);
        fields.push(`${key} = ?`); params.push(n);
      }
    }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(labIdOf(req));
    await pool.query(`UPDATE labs SET ${fields.join(', ')} WHERE id = ?`, params);
    const [[row]] = await pool.query('SELECT * FROM labs WHERE id = ?', [labIdOf(req)]);
    res.json({ message: 'Lab settings saved successfully.', lab: labPublic(row) });
  } catch (err) { next(err); }
});

// Logo upload (Lab tab): PNG/JPG, max 2 MB, shown in the dashboard
// banner and in slip/report headers.
router.post('/lab-settings/logo', requirePermission('Lab Setting'), (req, res, next) => {
  logoUpload.single('logo')(req, res, async (err) => {
    if (err) return bad(res, err.message || 'Logo upload failed. PNG/JPG up to 2 MB.');
    try {
      if (!req.file) return bad(res, 'Choose a PNG or JPG logo image (max 2 MB).');
      const relPath = `logos/${req.file.filename}`;
      await pool.query('UPDATE labs SET logo_path = ? WHERE id = ?', [relPath, labIdOf(req)]);
      res.json({ message: 'Logo uploaded successfully.', logoUrl: `/uploads/${relPath}` });
    } catch (e) { next(e); }
  });
});

// ---- password change -------------------------------------------------------
// POST /change-password — verifies the current password, stores the new
// one as a bcrypt hash, and returns a flag telling the client to sign
// the user out (all tabs) so they must sign in with the new password.
router.post('/change-password', requirePermission('Password'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.currentPassword || !b.newPassword || !b.confirmPassword) {
      return bad(res, 'Current Password, New Password and Confirm New Password are all required.');
    }
    if (b.newPassword !== b.confirmPassword) return bad(res, 'New Password and Confirm New Password do not match.');
    if (String(b.newPassword).length < 6) return bad(res, 'New password must be at least 6 characters.');
    if (b.newPassword === b.currentPassword) return bad(res, 'New password must be different from the current password.');
    const [[op]] = await pool.query('SELECT id, password_hash FROM operators WHERE id = ?', [req.user.id]);
    if (!op) return notFound(res, 'Operator not found.');
    const ok = await bcrypt.compare(String(b.currentPassword), op.password_hash);
    if (!ok) return bad(res, 'Current Password is incorrect.');
    await pool.query('UPDATE operators SET password_hash = ? WHERE id = ?', [await bcrypt.hash(String(b.newPassword), 10), op.id]);
    res.json({ message: 'Password changed successfully. Please sign in again with your new password.', signOut: true });
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.applyFormulas = applyFormulas;
