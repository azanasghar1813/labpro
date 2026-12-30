// Phase 5 — Polish APIs under /api/v2: Vendors, Expenses, Inventory,
// Account Reports (all 8 tabs), Support tickets, LIS analysers + result
// import, Phlebotomy, Refunds, SMS/email settings, Backup/restore,
// Consultants, Delete Lab Data, Subscription status, Audit log.
// All routes are JWT authenticated and permission-gated per the
// 25-permission matrix (§3.16). Nothing here fakes a result: a test-send
// with no provider configured says so, a backup is a real mysqldump, and
// a restore is validated before it is applied.
const express = require('express');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const multer = require('multer');
const { spawn, execFile } = require('child_process');
const config = require('../config');
const { pool } = require('../db');
const { writeOutbox, writeCaseOutbox, writeCaseTestOutbox, writeCaseTestsOutboxForCase } = require('../outbox');
const { COLLECTION_RESULTED } = require('./clinical');
const { authenticate, loadPermissions, requirePermission, requireAnyPermission } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, loadPermissions);

function bad(res, message) { return res.status(400).json({ error: 'Bad Request', message }); }
function notFound(res, message) { return res.status(404).json({ error: 'Not Found', message }); }
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function money(v) { return v === null || v === undefined ? null : Number(v); }
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function isDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime()); }
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const labIdOf = (req) => req.user.lab_id;

// Audit trail for money- and data-destructive actions.
async function audit(conn, labId, operatorId, action, entity, entityId, details) {
  await conn.query(
    'INSERT INTO audit_log (lab_id, operator_id, action, entity, entity_id, details) VALUES (?,?,?,?,?,?)',
    [labId, operatorId, action, entity || null, entityId || null, details || null],
  );
}

function dateRange(req) {
  const from = isDate(req.query.dateFrom) ? req.query.dateFrom : todayStr();
  const to = isDate(req.query.dateTo) ? req.query.dateTo : todayStr();
  if (from > to) return { error: 'Date From must be on or before Date To.' };
  return { from, to };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB cap for CSV imports and SQL restores
});

// ---- vendors ---------------------------------------------------------------
// The original's Add Expense could never save: its vendor dropdown held
// only "Select vendor" because no vendor could be created. Vendors are a
// real entity here (create/edit/delete), and expenses link to them.

function vendorRow(r) {
  return { id: r.id, name: r.name, contact: r.contact, address: r.address, isActive: r.is_active === 1 };
}

router.get('/vendors', requireAnyPermission('Expenses', 'Reception', 'Search'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const where = ['lab_id = ?'];
    const params = [labIdOf(req)];
    if (q) { where.push('(name LIKE ? OR contact LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    const [rows] = await pool.query(`SELECT * FROM vendors WHERE ${where.join(' AND ')} ORDER BY name`, params);
    res.json({ vendors: rows.map(vendorRow) });
  } catch (err) { next(err); }
});

router.post('/vendors', requirePermission('Expenses'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) return bad(res, 'Vendor Name is required.');
    try {
      const [ins] = await pool.query(
        'INSERT INTO vendors (lab_id, name, contact, address, is_active) VALUES (?,?,?,?,?)',
        [labIdOf(req), String(b.name).trim(), b.contact || null, b.address || null, b.isActive === false ? 0 : 1],
      );
      const [[row]] = await pool.query('SELECT * FROM vendors WHERE id = ?', [ins.insertId]);
      res.status(201).json(vendorRow(row));
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return bad(res, `A vendor named "${String(b.name).trim()}" already exists.`);
      throw err;
    }
  } catch (err) { next(err); }
});

router.put('/vendors/:id', requirePermission('Expenses'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (b.name !== undefined && !String(b.name).trim()) return bad(res, 'Vendor Name is required.');
    const fields = [];
    const params = [];
    if (b.name !== undefined) { fields.push('name = ?'); params.push(String(b.name).trim()); }
    if (b.contact !== undefined) { fields.push('contact = ?'); params.push(b.contact || null); }
    if (b.address !== undefined) { fields.push('address = ?'); params.push(b.address || null); }
    if (b.isActive !== undefined) { fields.push('is_active = ?'); params.push(b.isActive ? 1 : 0); }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(Number(req.params.id), labIdOf(req));
    try {
      const [r] = await pool.query(`UPDATE vendors SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
      if (r.affectedRows === 0) return notFound(res, 'Vendor not found.');
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return bad(res, 'A vendor with that name already exists.');
      throw err;
    }
    // Keep the denormalised vendor name on linked expenses in sync.
    if (b.name !== undefined) {
      await pool.query('UPDATE expenses SET vendor = ? WHERE vendor_id = ? AND lab_id = ?', [String(b.name).trim(), Number(req.params.id), labIdOf(req)]);
    }
    const [[row]] = await pool.query('SELECT * FROM vendors WHERE id = ?', [Number(req.params.id)]);
    res.json(vendorRow(row));
  } catch (err) { next(err); }
});

router.delete('/vendors/:id', requirePermission('Expenses'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [[used]] = await pool.query('SELECT COUNT(*) AS n FROM expenses WHERE vendor_id = ? AND lab_id = ?', [id, labIdOf(req)]);
    if (Number(used.n) > 0) {
      return bad(res, `This vendor is used by ${used.n} expense record(s) and cannot be deleted. Deactivate it instead, or reassign those expenses first.`);
    }
    const [r] = await pool.query('DELETE FROM vendors WHERE id = ? AND lab_id = ?', [id, labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Vendor not found.');
    await audit(pool, labIdOf(req), req.user.id, 'vendor.delete', 'vendor', id, `Vendor ${id} deleted.`);
    res.json({ message: 'Vendor deleted successfully.' });
  } catch (err) { next(err); }
});

// ---- expenses --------------------------------------------------------------

function expenseRow(r) {
  return {
    id: r.id, vendorId: r.vendor_id, vendor: r.vendor_name || r.vendor,
    purpose: r.purpose, category: r.category, invoiceNo: r.invoice_no,
    amount: money(r.amount), date: r.expense_date, recordedBy: r.recorded_by_name || null,
  };
}

router.get('/expenses', requirePermission('Expenses'), async (req, res, next) => {
  try {
    const range = dateRange(req);
    if (range.error) return bad(res, range.error);
    const vendorId = num(req.query.vendorId);
    const purpose = String(req.query.purpose || '').trim();
    const invoice = String(req.query.invoice || '').trim();
    const where = ['e.lab_id = ?', 'e.expense_date >= ?', 'e.expense_date <= ?'];
    const params = [labIdOf(req), range.from, range.to];
    if (vendorId) { where.push('e.vendor_id = ?'); params.push(vendorId); }
    if (purpose) { where.push('e.purpose LIKE ?'); params.push(`%${purpose}%`); }
    if (invoice) { where.push('e.invoice_no LIKE ?'); params.push(`%${invoice}%`); }
    const [rows] = await pool.query(
      `SELECT e.*, v.name AS vendor_name, o.name AS recorded_by_name
       FROM expenses e
       LEFT JOIN vendors v ON v.id = e.vendor_id
       LEFT JOIN operators o ON o.id = e.recorded_by
       WHERE ${where.join(' AND ')} ORDER BY e.expense_date DESC, e.id DESC`,
      params,
    );
    const [[totals]] = await pool.query(
      `SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total FROM expenses e WHERE ${where.join(' AND ')}`,
      params,
    );
    res.json({ from: range.from, to: range.to, total: Number(totals.count), totalAmount: money(totals.total), expenses: rows.map(expenseRow) });
  } catch (err) { next(err); }
});

router.post('/expenses', requirePermission('Expenses'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const vendorId = num(b.vendorId);
    const amount = num(b.amount);
    const errors = [];
    if (!vendorId) errors.push('Vendor is required.');
    if (!b.purpose || !String(b.purpose).trim()) errors.push('Purpose is required.');
    if (amount === null || amount <= 0) errors.push('Amount must be greater than 0.');
    if (!isDate(b.date)) errors.push('Date is required (YYYY-MM-DD).');
    if (errors.length > 0) return bad(res, errors.join(' '));
    const [[v]] = await pool.query('SELECT id, name FROM vendors WHERE id = ? AND lab_id = ?', [vendorId, labIdOf(req)]);
    if (!v) return bad(res, 'Vendor not found for this lab.');
    const [ins] = await pool.query(
      'INSERT INTO expenses (lab_id, vendor_id, vendor, purpose, category, invoice_no, amount, expense_date, recorded_by) VALUES (?,?,?,?,?,?,?,?,?)',
      [labIdOf(req), v.id, v.name, String(b.purpose).trim(), b.category ? String(b.category).trim() : null,
       b.invoiceNo ? String(b.invoiceNo).trim() : null, round2(amount), b.date, req.user.id],
    );
    const [[row]] = await pool.query(
      `SELECT e.*, v.name AS vendor_name, o.name AS recorded_by_name FROM expenses e
       LEFT JOIN vendors v ON v.id = e.vendor_id LEFT JOIN operators o ON o.id = e.recorded_by WHERE e.id = ?`,
      [ins.insertId],
    );
    res.status(201).json(expenseRow(row));
  } catch (err) { next(err); }
});

router.put('/expenses/:id', requirePermission('Expenses'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const id = Number(req.params.id);
    const [[existing]] = await pool.query('SELECT id FROM expenses WHERE id = ? AND lab_id = ?', [id, labIdOf(req)]);
    if (!existing) return notFound(res, 'Expense not found.');
    const fields = [];
    const params = [];
    if (b.vendorId !== undefined) {
      const vendorId = num(b.vendorId);
      if (!vendorId) return bad(res, 'Vendor is required.');
      const [[v]] = await pool.query('SELECT id, name FROM vendors WHERE id = ? AND lab_id = ?', [vendorId, labIdOf(req)]);
      if (!v) return bad(res, 'Vendor not found for this lab.');
      fields.push('vendor_id = ?', 'vendor = ?'); params.push(v.id, v.name);
    }
    if (b.purpose !== undefined) { if (!String(b.purpose).trim()) return bad(res, 'Purpose is required.'); fields.push('purpose = ?'); params.push(String(b.purpose).trim()); }
    if (b.category !== undefined) { fields.push('category = ?'); params.push(b.category ? String(b.category).trim() : null); }
    if (b.invoiceNo !== undefined) { fields.push('invoice_no = ?'); params.push(b.invoiceNo ? String(b.invoiceNo).trim() : null); }
    if (b.amount !== undefined) { const a = num(b.amount); if (a === null || a <= 0) return bad(res, 'Amount must be greater than 0.'); fields.push('amount = ?'); params.push(round2(a)); }
    if (b.date !== undefined) { if (!isDate(b.date)) return bad(res, 'Date must be YYYY-MM-DD.'); fields.push('expense_date = ?'); params.push(b.date); }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(id, labIdOf(req));
    await pool.query(`UPDATE expenses SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
    const [[row]] = await pool.query(
      `SELECT e.*, v.name AS vendor_name, o.name AS recorded_by_name FROM expenses e
       LEFT JOIN vendors v ON v.id = e.vendor_id LEFT JOIN operators o ON o.id = e.recorded_by WHERE e.id = ?`,
      [id],
    );
    res.json(expenseRow(row));
  } catch (err) { next(err); }
});

router.delete('/expenses/:id', requirePermission('Expenses'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM expenses WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Expense not found.');
    res.json({ message: 'Expense deleted successfully.' });
  } catch (err) { next(err); }
});

// ---- inventory -------------------------------------------------------------
// Running balance is stored on the item AND on every transaction
// (balance_after), so the balance can be recomputed from the ledger at any
// time. OUT is refused when it would take the balance below zero.

function inventoryRow(r, txn) {
  return {
    id: r.id, name: r.name, company: r.company, quantity: r.quantity, balance: r.balance,
    lowStockThreshold: r.low_stock_threshold, expireDate: r.expire_date,
    lastReceived: r.last_received, code: r.code, status: r.status,
    lowStock: r.balance <= r.low_stock_threshold,
    expiringSoon: r.expire_date ? daysUntil(r.expire_date) <= 60 : false,
    expired: r.expire_date ? daysUntil(r.expire_date) < 0 : false,
    daysUntilExpiry: r.expire_date ? daysUntil(r.expire_date) : null,
    transactions: txn || undefined,
  };
}

function daysUntil(dateValue) {
  const d = dateValue instanceof Date ? dateValue : new Date(dateValue);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}

async function recomputeItemStatus(conn, itemId) {
  const [[r]] = await conn.query('SELECT balance, expire_date, low_stock_threshold FROM inventory_items WHERE id = ?', [itemId]);
  if (!r) return;
  let status = 'In Stock';
  if (r.balance <= 0) status = 'Out of Stock';
  else if (r.balance <= r.low_stock_threshold) status = 'Low Stock';
  if (r.expire_date && daysUntil(r.expire_date) < 0) status = 'Expired';
  await conn.query('UPDATE inventory_items SET status = ? WHERE id = ?', [status, itemId]);
}

router.get('/inventory', requirePermission('Inventory'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const sort = String(req.query.sort || 'name');
    const where = ['lab_id = ?'];
    const params = [labIdOf(req)];
    if (q) { where.push('(name LIKE ? OR company LIKE ? OR code LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    if (status) { where.push('status = ?'); params.push(status); }
    const order = sort === 'expiry' ? 'expire_date IS NULL, expire_date ASC' : sort === 'balance' ? 'balance ASC' : 'name ASC';
    const [rows] = await pool.query(`SELECT * FROM inventory_items WHERE ${where.join(' AND ')} ORDER BY ${order}`, params);
    const out = [];
    for (const r of rows) {
      const [txns] = await pool.query(
        `SELECT it.id, it.type, it.quantity, it.balance_after, it.notes, it.created_at, o.name AS recorded_by
         FROM inventory_transactions it LEFT JOIN operators o ON o.id = it.recorded_by
         WHERE it.inventory_item_id = ? ORDER BY it.created_at DESC, it.id DESC LIMIT 20`, [r.id],
      );
      const [[sums]] = await pool.query(
        'SELECT COALESCE(SUM(CASE WHEN type = ? THEN quantity ELSE 0 END), 0) AS total_in, COALESCE(SUM(CASE WHEN type = ? THEN quantity ELSE 0 END), 0) AS total_out FROM inventory_transactions WHERE inventory_item_id = ?',
        ['IN', 'OUT', r.id],
      );
      out.push({ ...inventoryRow(r), totalIn: Number(sums.total_in), totalOut: Number(sums.total_out), transactions: txns.map((t) => ({ id: t.id, type: t.type, quantity: t.quantity, balanceAfter: t.balance_after, notes: t.notes, recordedBy: t.recorded_by, createdAt: t.created_at })) });
    }
    res.json({ items: out });
  } catch (err) { next(err); }
});

// Low-stock + expiry warnings (shown on the Dashboard and the Inventory
// screen): balance at/below threshold, expiring within 60 days, expired.
router.get('/inventory/warnings', requireAnyPermission('Inventory', 'Dashboard'), async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM inventory_items WHERE lab_id = ? ORDER BY expire_date IS NULL, expire_date ASC', [labIdOf(req)]);
    const warnings = rows
      .map((r) => {
        const w = [];
        if (r.balance <= 0) w.push('out of stock');
        else if (r.balance <= r.low_stock_threshold) w.push(`low stock (balance ${r.balance}, threshold ${r.low_stock_threshold})`);
        if (r.expire_date) {
          const d = daysUntil(r.expire_date);
          if (d < 0) w.push(`expired ${-d} day(s) ago (${r.expire_date})`);
          else if (d <= 60) w.push(`expires in ${d} day(s) (${r.expire_date})`);
        }
        return w.length > 0 ? { id: r.id, name: r.name, balance: r.balance, expireDate: r.expire_date, warnings: w } : null;
      })
      .filter(Boolean);
    res.json({ warnings });
  } catch (err) { next(err); }
});

router.post('/inventory', requirePermission('Inventory'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) return bad(res, 'Inventory Name is required.');
    const qty = b.quantity === undefined || b.quantity === '' ? 0 : num(b.quantity);
    if (qty === null || qty < 0 || !Number.isInteger(qty)) return bad(res, 'Quantity must be a whole number of 0 or more.');
    const threshold = b.lowStockThreshold === undefined || b.lowStockThreshold === '' ? 10 : num(b.lowStockThreshold);
    if (threshold === null || threshold < 0 || !Number.isInteger(threshold)) return bad(res, 'Low Stock Threshold must be a whole number of 0 or more.');
    if (b.expireDate && !isDate(b.expireDate)) return bad(res, 'Expire Date must be YYYY-MM-DD.');
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [ins] = await conn.query(
        'INSERT INTO inventory_items (lab_id, name, company, quantity, balance, low_stock_threshold, expire_date, last_received, code, status) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [labIdOf(req), String(b.name).trim(), b.company || null, qty, qty, threshold,
         b.expireDate || null, qty > 0 ? todayStr() : null, b.code || null, qty > 0 ? 'In Stock' : 'Out of Stock'],
      );
      if (qty > 0) {
        await conn.query(
          'INSERT INTO inventory_transactions (inventory_item_id, type, quantity, balance_after, notes, recorded_by) VALUES (?,?,?,?,?,?)',
          [ins.insertId, 'IN', qty, qty, 'Opening stock', req.user.id],
        );
      }
      await recomputeItemStatus(conn, ins.insertId);
      await conn.commit();
      const [[row]] = await pool.query('SELECT * FROM inventory_items WHERE id = ?', [ins.insertId]);
      res.status(201).json(inventoryRow(row));
    } catch (err) { await conn.rollback(); throw err; } finally { conn.release(); }
  } catch (err) { next(err); }
});

router.put('/inventory/:id', requirePermission('Inventory'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const id = Number(req.params.id);
    const [[existing]] = await pool.query('SELECT * FROM inventory_items WHERE id = ? AND lab_id = ?', [id, labIdOf(req)]);
    if (!existing) return notFound(res, 'Inventory item not found.');
    const fields = [];
    const params = [];
    if (b.name !== undefined) { if (!String(b.name).trim()) return bad(res, 'Inventory Name is required.'); fields.push('name = ?'); params.push(String(b.name).trim()); }
    if (b.company !== undefined) { fields.push('company = ?'); params.push(b.company || null); }
    if (b.code !== undefined) { fields.push('code = ?'); params.push(b.code || null); }
    if (b.expireDate !== undefined) { if (b.expireDate && !isDate(b.expireDate)) return bad(res, 'Expire Date must be YYYY-MM-DD.'); fields.push('expire_date = ?'); params.push(b.expireDate || null); }
    if (b.lowStockThreshold !== undefined) { const t = num(b.lowStockThreshold); if (t === null || t < 0 || !Number.isInteger(t)) return bad(res, 'Low Stock Threshold must be a whole number of 0 or more.'); fields.push('low_stock_threshold = ?'); params.push(t); }
    if (fields.length === 0) return bad(res, 'Nothing to update. Quantity changes go through In/Out transactions, never by editing the balance directly.');
    params.push(id, labIdOf(req));
    await pool.query(`UPDATE inventory_items SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
    const conn = await pool.getConnection();
    try { await recomputeItemStatus(conn, id); } finally { conn.release(); }
    const [[row]] = await pool.query('SELECT * FROM inventory_items WHERE id = ?', [id]);
    res.json(inventoryRow(row));
  } catch (err) { next(err); }
});

router.delete('/inventory/:id', requirePermission('Inventory'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM inventory_items WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Inventory item not found.');
    await audit(pool, labIdOf(req), req.user.id, 'inventory.delete', 'inventory_item', Number(req.params.id), 'Inventory item deleted (its transactions were deleted with it).');
    res.json({ message: 'Inventory item deleted successfully.' });
  } catch (err) { next(err); }
});

// Adjust stock: IN adds, OUT removes. OUT beyond the balance is refused.
// The item's balance/quantity and the transaction's balance_after are
// updated in one transaction, so the ledger can never disagree with the item.
router.post('/inventory/:id/adjust', requirePermission('Inventory'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    const id = Number(req.params.id);
    const type = b.type === 'OUT' ? 'OUT' : b.type === 'IN' ? 'IN' : null;
    const qty = num(b.quantity);
    if (!type) return bad(res, 'Type must be IN or OUT.');
    if (qty === null || qty <= 0 || !Number.isInteger(qty)) return bad(res, 'Quantity must be a whole number greater than 0.');
    await conn.beginTransaction();
    const [[item]] = await conn.query('SELECT * FROM inventory_items WHERE id = ? AND lab_id = ? FOR UPDATE', [id, labIdOf(req)]);
    if (!item) { await conn.rollback(); return notFound(res, 'Inventory item not found.'); }
    const newBalance = type === 'IN' ? item.balance + qty : item.balance - qty;
    if (newBalance < 0) {
      await conn.rollback();
      return bad(res, `Cannot take OUT ${qty}: only ${item.balance} in stock for "${item.name}".`);
    }
    await conn.query(
      'INSERT INTO inventory_transactions (inventory_item_id, type, quantity, balance_after, notes, recorded_by) VALUES (?,?,?,?,?,?)',
      [id, type, qty, newBalance, b.notes ? String(b.notes).trim() : null, req.user.id],
    );
    await conn.query(
      'UPDATE inventory_items SET balance = ?, quantity = ?, last_received = ? WHERE id = ?',
      [newBalance, newBalance, type === 'IN' ? todayStr() : item.last_received, id],
    );
    await recomputeItemStatus(conn, id);
    await conn.commit();
    const [[row]] = await pool.query('SELECT * FROM inventory_items WHERE id = ?', [id]);
    res.json({ message: `${type === 'IN' ? 'Stock received' : 'Stock issued'}: balance is now ${newBalance}.`, item: inventoryRow(row) });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

// ---- account reports -----------------------------------------------------
// GET /account-reports?dateFrom&dateTo&collectionPointId&panelId — all 8
// tabs in one response, computed from the live database (§3.17):
// Department, Workload, Expense, Outsource, C-Points, Panels, Share,
// Account. The Account tab keeps the original's gate: it returns nothing
// until a collection point is selected ("Please select a collection point
// first") and then shows only that collection point's cases.

router.get('/account-reports', requirePermission('Account Reports'), async (req, res, next) => {
  try {
    const range = dateRange(req);
    if (range.error) return bad(res, range.error);
    const cpId = num(req.query.collectionPointId);
    const panelId = num(req.query.panelId);
    const labId = labIdOf(req);

    // Base case filter shared by the case-derived tabs.
    const caseWhere = ['c.lab_id = ?', "c.status <> 'CANCELLED'", 'DATE(c.created_at) >= ?', 'DATE(c.created_at) <= ?'];
    const caseParams = [labId, range.from, range.to];
    if (cpId) { caseWhere.push('c.collection_point_id = ?'); caseParams.push(cpId); }
    if (panelId) { caseWhere.push('c.panel_id = ?'); caseParams.push(panelId); }
    const caseWhereSql = caseWhere.join(' AND ');

    // Department: records = distinct cases with a test in the department,
    // tests = number of case tests in the department.
    const [departments] = await pool.query(
      `SELECT d.name AS department, COUNT(DISTINCT ct.case_id) AS records, COUNT(*) AS tests
       FROM case_tests ct
       JOIN cases c ON c.id = ct.case_id
       JOIN tests t ON t.id = ct.test_id
       LEFT JOIN departments d ON d.id = t.department_id
       WHERE ${caseWhereSql}
       GROUP BY d.name ORDER BY d.name`,
      caseParams,
    );

    // Workload: per test, with Paid / Due / Refund allocated across the
    // case's tests in proportion to each test's net (so the per-test rows
    // always add up to the case totals — no double counting).
    const [workRows] = await pool.query(
      `SELECT ct.test_id, t.name AS test_name,
              COUNT(*) AS test_count,
              SUM(ct.charges) AS charges, SUM(ct.discount) AS discount, SUM(ct.net) AS net,
              c.id AS case_db_id, c.net AS case_net, c.paid AS case_paid, c.due_paid AS case_due_paid
       FROM case_tests ct
       JOIN cases c ON c.id = ct.case_id
       JOIN tests t ON t.id = ct.test_id
       WHERE ${caseWhereSql}
       GROUP BY ct.test_id, t.name, c.id, c.net, c.paid, c.due_paid`,
      caseParams,
    );
    const [refundRows] = await pool.query(
      `SELECT r.case_id, SUM(r.amount) AS refunded FROM case_refunds r
       JOIN cases c ON c.id = r.case_id WHERE ${caseWhereSql} GROUP BY r.case_id`,
      caseParams,
    );
    const refundByCase = new Map(refundRows.map((r) => [r.case_id, Number(r.refunded)]));
    const workloadMap = new Map();
    for (const w of workRows) {
      const key = w.test_id;
      const entry = workloadMap.get(key) || { testId: key, testName: w.test_name, testCount: 0, charges: 0, discount: 0, net: 0, paid: 0, due: 0, refund: 0 };
      const caseNet = Number(w.case_net) || 0;
      const share = caseNet > 0 ? Number(w.net) / caseNet : 0;
      entry.testCount += 1;
      entry.charges = round2(entry.charges + Number(w.charges));
      entry.discount = round2(entry.discount + Number(w.discount));
      entry.net = round2(entry.net + Number(w.net));
      entry.paid = round2(entry.paid + share * (Number(w.case_paid) + Number(w.case_due_paid)));
      entry.refund = round2(entry.refund + share * (refundByCase.get(w.case_db_id) || 0));
      entry.due = round2(entry.net - entry.paid - entry.refund);
      workloadMap.set(key, entry);
    }
    const workload = [...workloadMap.values()].sort((a, b) => a.testName.localeCompare(b.testName));

    // Expense tab: the same list as /expenses for the period.
    const [expenseRows] = await pool.query(
      `SELECT e.*, v.name AS vendor_name, o.name AS recorded_by_name
       FROM expenses e LEFT JOIN vendors v ON v.id = e.vendor_id
       LEFT JOIN operators o ON o.id = e.recorded_by
       WHERE e.lab_id = ? AND e.expense_date >= ? AND e.expense_date <= ?
       ORDER BY e.expense_date DESC, e.id DESC`,
      [labId, range.from, range.to],
    );
    const [[expenseTotal]] = await pool.query(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE lab_id = ? AND expense_date >= ? AND expense_date <= ?',
      [labId, range.from, range.to],
    );

    // Outsource: tests sent to an outside lab in the period.
    const [outsource] = await pool.query(
      `SELECT ct.id, t.name AS test_name, ol.name AS lab_name, p.full_name AS patient_name,
              ct.status, c.created_at AS date, c.case_id
       FROM case_tests ct
       JOIN cases c ON c.id = ct.case_id
       JOIN tests t ON t.id = ct.test_id
       JOIN outsource_labs ol ON ol.id = ct.outsource_lab_id
       JOIN patients p ON p.id = c.patient_id
       WHERE ${caseWhereSql}
       ORDER BY c.created_at DESC`,
      caseParams,
    );

    // Collection points: distinct patients per collection point.
    const [cpoints] = await pool.query(
      `SELECT cp.id, cp.name, COUNT(DISTINCT c.patient_id) AS patients
       FROM cases c JOIN collection_points cp ON cp.id = c.collection_point_id
       WHERE ${caseWhereSql}
       GROUP BY cp.id, cp.name ORDER BY cp.name`,
      caseParams,
    );

    // Panels: distinct patients per panel.
    const [panels] = await pool.query(
      `SELECT pn.id, pn.name, COUNT(DISTINCT c.patient_id) AS patients
       FROM cases c JOIN panels pn ON pn.id = c.panel_id
       WHERE ${caseWhereSql}
       GROUP BY pn.id, pn.name ORDER BY pn.name`,
      caseParams,
    );

    // Share: consultant share per test — Percentage of the test net, or a
    // fixed amount per test (§3.7).
    const [shareRows] = await pool.query(
      `SELECT co.id, co.name, co.share_type, co.share_value, ct.net
       FROM case_tests ct
       JOIN cases c ON c.id = ct.case_id
       JOIN consultants co ON co.id = c.consultant_id
       WHERE ${caseWhereSql}`,
      caseParams,
    );
    const shareMap = new Map();
    for (const s of shareRows) {
      const entry = shareMap.get(s.id) || { consultantId: s.id, consultantName: s.name, tests: 0, share: 0 };
      entry.tests += 1;
      const value = Number(s.share_value) || 0;
      entry.share = round2(entry.share + (s.share_type === 'Fixed' ? value : (Number(s.net) * value) / 100));
      shareMap.set(s.id, entry);
    }
    const share = [...shareMap.values()].sort((a, b) => a.consultantName.localeCompare(b.consultantName));

    // Account tab — gated on a collection point (§3.17). Daily rows for
    // that collection point only. Paid = booking-time payments on cases
    // created that day; Due Received = due payments actually received that
    // day; Cash = Paid + Due Received − Expenses.
    let account = null;
    if (!cpId) {
      account = { gated: true, message: 'Please select a collection point first.' };
    } else {
      const [[cp]] = await pool.query('SELECT id, name FROM collection_points WHERE id = ? AND lab_id = ?', [cpId, labId]);
      if (!cp) return bad(res, 'Collection point not found for this lab.');
      const [daily] = await pool.query(
        `SELECT DATE(c.created_at) AS day,
                COUNT(DISTINCT c.patient_id) AS patients,
                COALESCE(SUM(c.total), 0) AS total_bill,
                COALESCE(SUM(c.discount_amount), 0) AS discount,
                COALESCE(SUM(c.net), 0) AS net_bill,
                COALESCE(SUM(c.paid), 0) AS paid,
                COALESCE(SUM(c.balance), 0) AS dues
         FROM cases c
         WHERE c.lab_id = ? AND c.collection_point_id = ? AND c.status <> 'CANCELLED'
           AND DATE(c.created_at) >= ? AND DATE(c.created_at) <= ?
         GROUP BY DATE(c.created_at) ORDER BY day`,
        [labId, cpId, range.from, range.to],
      );
      const [dueReceivedRows] = await pool.query(
        `SELECT DATE(cp.created_at) AS day, COALESCE(SUM(cp.amount), 0) AS due_received
         FROM case_payments cp JOIN cases c ON c.id = cp.case_id
         WHERE c.lab_id = ? AND c.collection_point_id = ? AND cp.is_due_payment = 1
           AND DATE(cp.created_at) >= ? AND DATE(cp.created_at) <= ?
         GROUP BY DATE(cp.created_at)`,
        [labId, cpId, range.from, range.to],
      );
      const dayKey = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
      const dueByDay = new Map(dueReceivedRows.map((r) => [dayKey(r.day), Number(r.due_received)]));
      const [expenseRows2] = await pool.query(
        'SELECT expense_date AS day, COALESCE(SUM(amount), 0) AS expenses FROM expenses WHERE lab_id = ? AND expense_date >= ? AND expense_date <= ? GROUP BY expense_date',
        [labId, range.from, range.to],
      );
      const expByDay = new Map(expenseRows2.map((r) => [dayKey(r.day), Number(r.expenses)]));
      const days = daily.map((d) => {
        const day = dayKey(d.day);
        const paid = round2(Number(d.paid));
        const dueReceived = round2(dueByDay.get(day) || 0);
        const expenses = round2(expByDay.get(day) || 0);
        return {
          date: day, patients: Number(d.patients), totalBill: money(d.total_bill),
          discount: money(d.discount), netBill: money(d.net_bill), paid,
          dueReceived, dues: money(d.dues), expenses,
          cash: round2(paid + dueReceived - expenses),
        };
      });
      const totals = days.reduce((a, d) => ({
        days: a.days + 1, patients: a.patients + d.patients,
        totalBill: round2(a.totalBill + d.totalBill), discount: round2(a.discount + d.discount),
        netBill: round2(a.netBill + d.netBill), paid: round2(a.paid + d.paid),
        dueReceived: round2(a.dueReceived + d.dueReceived), dues: round2(a.dues + d.dues),
        expenses: round2(a.expenses + d.expenses), cash: round2(a.cash + d.cash),
      }), { days: 0, patients: 0, totalBill: 0, discount: 0, netBill: 0, paid: 0, dueReceived: 0, dues: 0, expenses: 0, cash: 0 });
      account = { gated: false, collectionPoint: { id: cp.id, name: cp.name }, days, totals };
    }

    res.json({
      from: range.from, to: range.to,
      department: departments.map((d) => ({ department: d.department || 'Unassigned', records: Number(d.records), tests: Number(d.tests) })),
      workload,
      expense: { total: money(expenseTotal.total), records: expenseRows.map(expenseRow) },
      outsource: outsource.map((o) => ({ id: o.id, testName: o.test_name, labName: o.lab_name, patientName: o.patient_name, status: o.status, date: o.date, caseId: o.case_id })),
      collectionPoints: cpoints.map((c) => ({ id: c.id, name: c.name, patients: Number(c.patients) })),
      panels: panels.map((p) => ({ id: p.id, name: p.name, patients: Number(p.patients) })),
      share,
      account,
    });
  } catch (err) { next(err); }
});

// ---- support tickets -----------------------------------------------------
// §3.26: create/list/reply/close with real persistence. Status flow:
// PENDING -> IN_PROGRESS -> RESOLVED -> CLOSED (replies move a PENDING
// ticket to IN_PROGRESS).

const TICKET_STATUSES = ['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
const TICKET_PRIORITIES = ['Low', 'Medium', 'High'];

function ticketRow(r, replies) {
  return {
    id: r.id, subject: r.subject, ticketType: r.ticket_type, priority: r.priority,
    description: r.description, status: r.status, reply: r.reply,
    createdBy: r.created_by_name || null, createdAt: r.created_at,
    replies: replies || undefined,
  };
}

router.get('/support', requirePermission('Support'), async (req, res, next) => {
  try {
    const type = String(req.query.type || '').trim();
    const status = String(req.query.status || '').trim();
    const where = ['t.lab_id = ?'];
    const params = [labIdOf(req)];
    if (type) { where.push('t.ticket_type = ?'); params.push(type); }
    if (status) { where.push('t.status = ?'); params.push(status); }
    const [rows] = await pool.query(
      `SELECT t.*, o.name AS created_by_name FROM support_tickets t
       LEFT JOIN operators o ON o.id = t.created_by
       WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC, t.id DESC`,
      params,
    );
    res.json({ tickets: rows.map((r) => ticketRow(r)) });
  } catch (err) { next(err); }
});

router.get('/support/:id', requirePermission('Support'), async (req, res, next) => {
  try {
    const [[row]] = await pool.query(
      `SELECT t.*, o.name AS created_by_name FROM support_tickets t
       LEFT JOIN operators o ON o.id = t.created_by WHERE t.id = ? AND t.lab_id = ?`,
      [Number(req.params.id), labIdOf(req)],
    );
    if (!row) return notFound(res, 'Ticket not found.');
    const [replies] = await pool.query(
      `SELECT tr.id, tr.reply, tr.created_at, o.name AS replied_by FROM ticket_replies tr
       LEFT JOIN operators o ON o.id = tr.replied_by WHERE tr.ticket_id = ? ORDER BY tr.created_at, tr.id`,
      [row.id],
    );
    res.json(ticketRow(row, replies));
  } catch (err) { next(err); }
});

router.post('/support', requirePermission('Support'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.subject || !String(b.subject).trim()) return bad(res, 'Ticket Subject is required.');
    if (b.priority && !TICKET_PRIORITIES.includes(b.priority)) return bad(res, 'Priority must be Low, Medium or High.');
    const [ins] = await pool.query(
      'INSERT INTO support_tickets (lab_id, subject, ticket_type, priority, description, status, created_by) VALUES (?,?,?,?,?,?,?)',
      [labIdOf(req), String(b.subject).trim(), b.ticketType ? String(b.ticketType).trim() : null,
       b.priority || 'Low', b.description ? String(b.description).trim() : null, 'PENDING', req.user.id],
    );
    const [[row]] = await pool.query('SELECT * FROM support_tickets WHERE id = ?', [ins.insertId]);
    res.status(201).json({ message: 'Support / Ticket submitted successfully.', ticket: ticketRow(row) });
  } catch (err) { next(err); }
});

router.put('/support/:id', requirePermission('Support'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const id = Number(req.params.id);
    const [[existing]] = await pool.query('SELECT * FROM support_tickets WHERE id = ? AND lab_id = ?', [id, labIdOf(req)]);
    if (!existing) return notFound(res, 'Ticket not found.');
    const fields = [];
    const params = [];
    if (b.subject !== undefined) { if (!String(b.subject).trim()) return bad(res, 'Ticket Subject is required.'); fields.push('subject = ?'); params.push(String(b.subject).trim()); }
    if (b.ticketType !== undefined) { fields.push('ticket_type = ?'); params.push(b.ticketType ? String(b.ticketType).trim() : null); }
    if (b.priority !== undefined) { if (!TICKET_PRIORITIES.includes(b.priority)) return bad(res, 'Priority must be Low, Medium or High.'); fields.push('priority = ?'); params.push(b.priority); }
    if (b.description !== undefined) { fields.push('description = ?'); params.push(b.description ? String(b.description).trim() : null); }
    if (b.status !== undefined) {
      if (!TICKET_STATUSES.includes(b.status)) return bad(res, `Status must be one of: ${TICKET_STATUSES.join(', ')}.`);
      if (existing.status === 'CLOSED' && b.status !== 'CLOSED') return bad(res, 'A closed ticket cannot be reopened. Create a new ticket instead.');
      fields.push('status = ?'); params.push(b.status);
    }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(id, labIdOf(req));
    await pool.query(`UPDATE support_tickets SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
    const [[row]] = await pool.query('SELECT * FROM support_tickets WHERE id = ?', [id]);
    res.json(ticketRow(row));
  } catch (err) { next(err); }
});

// Reply to a ticket: appends to the thread and keeps support_tickets.reply
// as the latest reply. A reply to a PENDING ticket moves it to IN_PROGRESS.
router.post('/support/:id/reply', requirePermission('Support'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    if (!b.reply || !String(b.reply).trim()) return bad(res, 'Reply text is required.');
    const id = Number(req.params.id);
    await conn.beginTransaction();
    const [[existing]] = await conn.query('SELECT * FROM support_tickets WHERE id = ? AND lab_id = ? FOR UPDATE', [id, labIdOf(req)]);
    if (!existing) { await conn.rollback(); return notFound(res, 'Ticket not found.'); }
    if (existing.status === 'CLOSED') { await conn.rollback(); return bad(res, 'A closed ticket cannot receive replies. Create a new ticket instead.'); }
    await conn.query('INSERT INTO ticket_replies (ticket_id, reply, replied_by) VALUES (?,?,?)', [id, String(b.reply).trim(), req.user.id]);
    await conn.query(
      'UPDATE support_tickets SET reply = ?, status = ? WHERE id = ?',
      [String(b.reply).trim(), existing.status === 'PENDING' ? 'IN_PROGRESS' : existing.status, id],
    );
    await conn.commit();
    const [[row]] = await pool.query('SELECT * FROM support_tickets WHERE id = ?', [id]);
    res.json({ message: 'Reply added.', ticket: ticketRow(row) });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

router.delete('/support/:id', requirePermission('Support'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM support_tickets WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Ticket not found.');
    res.json({ message: 'Ticket deleted successfully.' });
  } catch (err) { next(err); }
});

// ---- LIS -------------------------------------------------------------------
// DECISION: build a REAL LIS module (not a "Coming Soon" page, not removed).
// Why: the lab's core value is results, and analysers are the source of
// most results in a real lab. What is real here:
//  * analyser registry (name/model/connection type/host/port/file path),
//  * Test Connection — a real TCP socket connect for TCP analysers, a real
//    file-exists/read check for file analysers (Serial honestly reports
//    that no serial port is reachable from this server),
//  * CSV result import with a preview step: rows are matched against real
//    cases/tests/parameters in this lab's database before anything is
//    written, then the import writes case_results with the same flag
//    computation and the same status flow as manual result entry, so
//    imported results appear in Results / WorkList / Critical / reports
//    exactly like hand-entered ones.

function analyserRow(r) {
  return {
    id: r.id, name: r.name, model: r.model, connectionType: r.connection_type,
    host: r.host, port: r.port, filePath: r.file_path, isActive: r.is_active === 1,
  };
}

router.get('/lis/analysers', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM analysers WHERE lab_id = ? ORDER BY name', [labIdOf(req)]);
    res.json({ analysers: rows.map(analyserRow) });
  } catch (err) { next(err); }
});

router.post('/lis/analysers', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) return bad(res, 'Analyser Name is required.');
    if (b.connectionType && !['CSV File', 'TCP Socket', 'Serial'].includes(b.connectionType)) {
      return bad(res, 'Connection Type must be CSV File, TCP Socket or Serial.');
    }
    if (b.connectionType === 'TCP Socket' && (!b.host || !num(b.port))) return bad(res, 'TCP Socket analysers need a Host and a Port.');
    try {
      const [ins] = await pool.query(
        'INSERT INTO analysers (lab_id, name, model, connection_type, host, port, file_path, is_active) VALUES (?,?,?,?,?,?,?,?)',
        [labIdOf(req), String(b.name).trim(), b.model || null, b.connectionType || 'CSV File',
         b.host || null, num(b.port), b.filePath || null, b.isActive === false ? 0 : 1],
      );
      const [[row]] = await pool.query('SELECT * FROM analysers WHERE id = ?', [ins.insertId]);
      res.status(201).json(analyserRow(row));
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return bad(res, `An analyser named "${String(b.name).trim()}" already exists.`);
      throw err;
    }
  } catch (err) { next(err); }
});

router.put('/lis/analysers/:id', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const id = Number(req.params.id);
    const [[existing]] = await pool.query('SELECT * FROM analysers WHERE id = ? AND lab_id = ?', [id, labIdOf(req)]);
    if (!existing) return notFound(res, 'Analyser not found.');
    const fields = [];
    const params = [];
    if (b.name !== undefined) { if (!String(b.name).trim()) return bad(res, 'Analyser Name is required.'); fields.push('name = ?'); params.push(String(b.name).trim()); }
    if (b.model !== undefined) { fields.push('model = ?'); params.push(b.model || null); }
    if (b.connectionType !== undefined) { if (!['CSV File', 'TCP Socket', 'Serial'].includes(b.connectionType)) return bad(res, 'Connection Type must be CSV File, TCP Socket or Serial.'); fields.push('connection_type = ?'); params.push(b.connectionType); }
    if (b.host !== undefined) { fields.push('host = ?'); params.push(b.host || null); }
    if (b.port !== undefined) { fields.push('port = ?'); params.push(num(b.port)); }
    if (b.filePath !== undefined) { fields.push('file_path = ?'); params.push(b.filePath || null); }
    if (b.isActive !== undefined) { fields.push('is_active = ?'); params.push(b.isActive ? 1 : 0); }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(id, labIdOf(req));
    try {
      await pool.query(`UPDATE analysers SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return bad(res, 'An analyser with that name already exists.');
      throw err;
    }
    const [[row]] = await pool.query('SELECT * FROM analysers WHERE id = ?', [id]);
    res.json(analyserRow(row));
  } catch (err) { next(err); }
});

router.delete('/lis/analysers/:id', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM analysers WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Analyser not found.');
    res.json({ message: 'Analyser deleted successfully.' });
  } catch (err) { next(err); }
});

// Real connection test: TCP = an actual socket connect with a 3 s timeout;
// CSV File = the configured path must exist and be readable on this server;
// Serial = honestly not reachable from this server (no serial device).
router.post('/lis/analysers/:id/test-connection', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const [[a]] = await pool.query('SELECT * FROM analysers WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (!a) return notFound(res, 'Analyser not found.');
    if (a.connection_type === 'TCP Socket') {
      const host = String(a.host || '').trim().toLowerCase();
      const port = Number(a.port);
      if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
        return res.json({ connected: false, message: 'Invalid host or port.' });
      }
      if (host === 'localhost' || host === '0.0.0.0' || host === '::1' || host.startsWith('127.') || host.startsWith('169.254.')) {
        return bad(res, 'Loopback and cloud metadata addresses are not allowed for analyser TCP connections.');
      }
      const ok = await new Promise((resolve) => {
        const sock = net.connect({ host: a.host, port, timeout: 3000 });
        sock.once('connect', () => { sock.destroy(); resolve(true); });
        sock.once('timeout', () => { sock.destroy(); resolve(false); });
        sock.once('error', () => resolve(false));
      });
      if (ok) return res.json({ connected: true, message: `Connected to ${a.host}:${port}.` });
      return res.json({ connected: false, message: `Could not connect to ${a.host}:${port} (connection refused or timed out after 3 seconds). Check that the analyser is on and reachable.` });
    }
    if (a.connection_type === 'CSV File') {
      if (!a.file_path) return res.json({ connected: false, message: 'No file path is configured for this analyser. Set the result-file path first.' });
      const fp = String(a.file_path);
      if (fp.includes('..') || /^\/(etc|proc|sys|dev|root)\b/i.test(fp) || /^[a-z]:\\windows\b/i.test(fp)) {
        return bad(res, 'Restricted or unsafe file path.');
      }
      try {
        await fs.promises.access(fp, fs.constants.R_OK);
        const st = await fs.promises.stat(fp);
        return res.json({ connected: true, message: `Result file is readable: ${fp} (${st.size} bytes).` });
      } catch {
        return res.json({ connected: false, message: `Result file is not readable on this server: ${fp}. Check the path and file permissions.` });
      }
    }
    return res.json({ connected: false, message: 'Serial analysers cannot be reached from this server (no serial port is available here). Use CSV File import for this analyser.' });
  } catch (err) { next(err); }
});

// Minimal CSV parser (quoted fields, CRLF) — no new dependency.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const pushField = () => { row.push(field); field = ''; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') pushField();
    else if (ch === '\r') { /* wait for \n */ }
    else if (ch === '\n') pushRow();
    else field += ch;
  }
  if (field !== '' || row.length > 0) pushRow();
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

// Match one import row against the live database: case by case_id,
// test on that case by name, parameter by sub-test name (Collection) or
// by the test itself (Single). Returns the row with match info + error.
async function matchImportRow(labId, r) {
  const out = { ...r, matched: false, error: null, caseDbId: null, caseTestId: null, subTestId: null, flag: '' };
  if (!r.caseId) { out.error = 'Case ID is missing.'; return out; }
  const [[c]] = await pool.query('SELECT c.id, c.case_id,c.visit_patient,p.gender FROM cases c JOIN patients p ON p.id=c.patient_id WHERE c.case_id = ? AND c.lab_id = ?', [r.caseId, labId]);
  if (!c) { out.error = `Case ${r.caseId} was not found in this lab.`; return out; }
  out.caseDbId = c.id;
  const female = require('../lib/workflow').visit(c).gender === 'Female';
  const [[ct]] = await pool.query(
    `SELECT ct.id, ct.test_id, t.name, t.pattern, t.ref_min_female,t.ref_max_female,t.ref_min, t.ref_max, t.min_critical, t.max_critical
     FROM case_tests ct JOIN tests t ON t.id = ct.test_id
     WHERE ct.case_id = ? AND LOWER(t.name) = LOWER(?)`,
    [c.id, r.testName || ''],
  );
  if (!ct) { out.error = `Test "${r.testName}" is not booked on case ${r.caseId}.`; return out; }
  out.caseTestId = ct.id;
  if (ct.pattern === 'Collection') {
    if (!r.parameter) { out.error = `Parameter is required for collection test "${r.testName}".`; return out; }
    const [[st]] = await pool.query(
      'SELECT id, ref_min_female,ref_max_female,ref_min, ref_max, min_critical, max_critical FROM sub_tests WHERE test_id = ? AND LOWER(name) = LOWER(?)',
      [ct.test_id, r.parameter],
    );
    if (!st) { out.error = `Parameter "${r.parameter}" does not exist on test "${r.testName}".`; return out; }
    out.subTestId = st.id;
    out.flag = computeFlag(r.value, female ? st.ref_min_female ?? st.ref_min : st.ref_min, female ? st.ref_max_female ?? st.ref_max : st.ref_max, st.min_critical, st.max_critical);
  } else {
    out.flag = computeFlag(r.value, female ? ct.ref_min_female ?? ct.ref_min : ct.ref_min, female ? ct.ref_max_female ?? ct.ref_max : ct.ref_max, ct.min_critical, ct.max_critical);
  }
  if (r.value === undefined || String(r.value).trim() === '') { out.error = 'Result value is empty.'; return out; }
  out.matched = true;
  return out;
}

// Flag computation — identical to manual result entry (clinical.js).
function computeFlag(value, refMin, refMax, critMin, critMax) {
  const v = num(value);
  if (v === null) return '';
  if (critMin !== null && critMin !== undefined && v < Number(critMin)) return 'CRITICAL_LOW';
  if (critMax !== null && critMax !== undefined && v > Number(critMax)) return 'CRITICAL_HIGH';
  if (refMin !== null && refMin !== undefined && v < Number(refMin)) return 'LOW';
  if (refMax !== null && refMax !== undefined && v > Number(refMax)) return 'HIGH';
  return '';
}

// Preview: parse an uploaded CSV and match every row — nothing is written.
router.post('/lis/import-preview', requirePermission('Result Entry'), (req, res, next) => {
  upload.single('file')(req, res, async (err) => {
    if (err) return bad(res, err.message || 'CSV upload failed. Max 50 MB.');
    try {
      if (!req.file) return bad(res, 'Choose a CSV result file to import.');
      const text = req.file.buffer.toString('utf8');
      const raw = parseCsv(text);
      if (raw.length < 2) return bad(res, 'The CSV file has no data rows. Expected a header row plus one row per result: case_id,test_name,parameter,value.');
      const header = raw[0].map((h) => String(h).trim().toLowerCase());
      const idx = {
        caseId: header.indexOf('case_id'), testName: header.indexOf('test_name'),
        parameter: header.indexOf('parameter'), value: header.indexOf('value'),
      };
      if (idx.caseId < 0 || idx.testName < 0 || idx.value < 0) {
        return bad(res, 'CSV header must include at least case_id, test_name and value (parameter is required for collection tests).');
      }
      const rows = [];
      for (const line of raw.slice(1)) {
        const r = {
          caseId: String(line[idx.caseId] || '').trim(),
          testName: String(line[idx.testName] || '').trim(),
          parameter: idx.parameter >= 0 ? String(line[idx.parameter] || '').trim() : '',
          value: String(line[idx.value] || '').trim(),
        };
        rows.push(await matchImportRow(labIdOf(req), r));
      }
      res.json({
        total: rows.length,
        matched: rows.filter((r) => r.matched).length,
        failed: rows.filter((r) => !r.matched).length,
        rows,
      });
    } catch (e) { next(e); }
  });
});

// Import: writes the previewed rows (matched ones only). Uses the same
// result tables, flag computation, history rows and status flow as manual
// result entry, so imported results behave identically downstream.
router.post('/lis/import', requirePermission('Result Entry'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    const analyserId = num(b.analyserId);
    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (rows.length === 0) return bad(res, 'No rows to import. Preview a CSV file first.');
    if (analyserId) {
      const [[a]] = await pool.query('SELECT id FROM analysers WHERE id = ? AND lab_id = ?', [analyserId, labIdOf(req)]);
      if (!a) return bad(res, 'Analyser not found for this lab.');
    }
    const [[lab]] = await pool.query('SELECT skip_verification FROM labs WHERE id = ?', [labIdOf(req)]);
    const skipVerification = lab ? lab.skip_verification === 1 : true;
    await conn.beginTransaction();
    let imported = 0;
    const errors = [];
    const touchedCases = new Set();
    for (const r of rows) {
      const m = await matchImportRow(labIdOf(req), r);
      if (!m.matched) { errors.push(`${r.caseId || '(no case)'} / ${r.testName || '(no test)'}: ${m.error}`); continue; }
      const [[allowed]] = await conn.query(
        "SELECT ct.id FROM case_tests ct JOIN cases c ON ct.case_id=c.id WHERE ct.id=? AND c.lab_id=? AND ct.sample_state='RECEIVED' AND ct.is_collected=1 AND c.is_verified=0 AND c.status='PENDING' FOR UPDATE",
        [m.caseTestId,labIdOf(req)]);
      if (!allowed) { errors.push('Uncollected or closed order.'); continue; }
      if (m.subTestId) {
        const [[existingRes]] = await conn.query(
          'SELECT id FROM case_results WHERE case_test_id = ? AND sub_test_id = ?',
          [m.caseTestId, m.subTestId],
        );
        const [crIns] = await conn.query(
          `INSERT INTO case_results (case_test_id, sub_test_id, result_value, flag, entered_by)
           VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE result_value = VALUES(result_value), flag = VALUES(flag), entered_by = VALUES(entered_by)`,
          [m.caseTestId, m.subTestId, String(r.value).trim(), m.flag, req.user.id],
        );
        await writeOutbox(conn, 'case_results', existingRes ? existingRes.id : crIns.insertId, existingRes ? 'UPDATE' : 'INSERT', {
          case_test_id: m.caseTestId, sub_test_id: m.subTestId, result_value: String(r.value).trim(),
        });
        await conn.query(
          'INSERT INTO case_result_history (case_test_id, sub_test_id, result_value, flag, entered_by) VALUES (?,?,?,?,?)',
          [m.caseTestId, m.subTestId, String(r.value).trim(), m.flag, req.user.id],
        );
      } else {
        await conn.query('UPDATE case_tests SET result_value = ?, flag = ? WHERE id = ?', [String(r.value).trim(), m.flag, m.caseTestId]);
        await writeCaseTestOutbox(conn, m.caseTestId, 'UPDATE');
        await conn.query(
          'INSERT INTO case_result_history (case_test_id, sub_test_id, result_value, flag, entered_by) VALUES (?,?,NULL,?,?)',
          [m.caseTestId, String(r.value).trim(), m.flag, req.user.id],
        );
      }
      imported += 1;
      touchedCases.add(m.caseDbId);
    }
    // Same status flow as manual entry: all tests resulted -> READY when
    // Skip Verification is ON, otherwise the case waits for Verification.
    for (const caseDbId of touchedCases) {
      await conn.query('UPDATE cases SET result_revision=result_revision+1 WHERE id=?',[caseDbId]);
      const [[counts]] = await conn.query(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN (t.pattern = 'Collection' AND ${COLLECTION_RESULTED})
                          OR (t.pattern <> 'Collection' AND ct.result_value IS NOT NULL)
                     THEN 1 ELSE 0 END) AS resulted
         FROM case_tests ct JOIN tests t ON t.id = ct.test_id WHERE ct.case_id = ?`,
        [caseDbId],
      );
      if (Number(counts.total) > 0 && Number(counts.resulted) === Number(counts.total)) {
        if (skipVerification) {
          await conn.query("UPDATE cases SET status = 'READY', is_verified = 1 WHERE id = ?", [caseDbId]);
          await writeCaseOutbox(conn, caseDbId, 'UPDATE');
        }
        await conn.query("UPDATE case_tests SET status = 'READY' WHERE case_id = ?", [caseDbId]);
        await writeCaseTestsOutboxForCase(conn, caseDbId);
      }
    }
    const [ins] = await conn.query(
      'INSERT INTO analyser_imports (analyser_id, lab_id, filename, rows_total, rows_imported, rows_failed, imported_by) VALUES (?,?,?,?,?,?,?)',
      [analyserId || null, labIdOf(req), b.filename || null, rows.length, imported, errors.length, req.user.id],
    );
    await conn.commit();
    res.json({ message: `Import complete: ${imported} result(s) imported, ${errors.length} row(s) skipped.`, importId: ins.insertId, imported, failed: errors.length, errors });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

router.get('/lis/imports', requirePermission('Result Entry'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT ai.*, a.name AS analyser_name, o.name AS imported_by_name
       FROM analyser_imports ai LEFT JOIN analysers a ON a.id = ai.analyser_id
       LEFT JOIN operators o ON o.id = ai.imported_by
       WHERE ai.lab_id = ? ORDER BY ai.created_at DESC, ai.id DESC LIMIT 50`,
      [labIdOf(req)],
    );
    res.json({
      imports: rows.map((r) => ({
        id: r.id, analyserId: r.analyser_id, analyserName: r.analyser_name, filename: r.filename,
        rowsTotal: r.rows_total, rowsImported: r.rows_imported, rowsFailed: r.rows_failed,
        importedBy: r.imported_by_name, createdAt: r.created_at,
      })),
    });
  } catch (err) { next(err); }
});

// ---- phlebotomy ------------------------------------------------------------
// §3.4: when the lab's Enable Phlebotomy toggle is OFF, the screen shows
// "Phlebotomy is disabled for this lab" and nothing else. When ON, it
// lists the lab's home-sample cases awaiting collection, and Mark Collected
// records the collection (case_tests.is_collected = 1, cases.collected_*).
// GET /lab-settings/phlebotomy is the flag the booking form reads so the
// home-collection fields only appear when the toggle is ON.

router.get('/lab-settings/phlebotomy', requireAnyPermission('Reception', 'Phlebotomy', 'Search'), async (req, res, next) => {
  try {
    const [[lab]] = await pool.query('SELECT enable_phlebotomy FROM labs WHERE id = ?', [labIdOf(req)]);
    res.json({ enablePhlebotomy: lab ? lab.enable_phlebotomy === 1 : false });
  } catch (err) { next(err); }
});

router.get('/phlebotomy', requirePermission('Phlebotomy'), async (req, res, next) => {
  try {
    const cpId = num(req.query.collectionPointId);
    const where = ['c.lab_id = ?', "c.status <> 'CANCELLED'"];
    const params = [labIdOf(req)];
    if (cpId) { where.push('c.collection_point_id = ?'); params.push(cpId); }
    const [rows] = await pool.query(
      `SELECT c.id, c.visit_patient, c.case_id, c.created_at, c.status, c.home_sample_address, c.collected_at,
              p.full_name, p.phone, p.address, cp.name AS collection_point,
              o.name AS collected_by_name,
              (SELECT COUNT(*) FROM case_tests ct WHERE ct.case_id = c.id AND ct.is_collected = 0) AS uncollected_tests,
              (SELECT COUNT(*) FROM case_tests ct WHERE ct.case_id = c.id) AS total_tests
       FROM cases c JOIN patients p ON p.id = c.patient_id
       LEFT JOIN collection_points cp ON cp.id = c.collection_point_id
       LEFT JOIN operators o ON o.id = c.collected_by
       WHERE ${where.join(' AND ')} ORDER BY c.created_at DESC`,
      params,
    );
    const samples = new Map();
    if (rows.length) {
      const [lines] = await pool.query(
        `SELECT ct.id,ct.case_id,ct.sample_state AS state,t.name,t.specimen,t.container,ct.sample_events
         FROM case_tests ct JOIN tests t ON t.id=ct.test_id WHERE ct.case_id IN (?) ORDER BY ct.id`,
        [rows.map(row=>row.id)]);
      for (const line of lines) {
        if (!samples.has(line.case_id)) samples.set(line.case_id,[]);
        const events = typeof line.sample_events === 'string' ? JSON.parse(line.sample_events) : line.sample_events;
        samples.get(line.case_id).push({...line,sample_events:undefined,last:events?.at(-1)});
      }
    }
    const [cps] = await pool.query('SELECT id, name FROM collection_points WHERE lab_id = ? AND is_active = 1 ORDER BY name', [labIdOf(req)]);
    res.json({
      enabled: true,
      collectionPoints: cps,
      cases: rows.map(require('../lib/workflow').visit).map((r) => ({
        samples:samples.get(r.id) || [],
        id: r.id, caseId: r.case_id, createdAt: r.created_at, status: r.status,
        patientName: r.full_name, phone: r.phone, address: r.address,
        homeSampleAddress: r.home_sample_address, collectionPoint: r.collection_point,
        uncollectedTests: Number(r.uncollected_tests), totalTests: Number(r.total_tests),
        collected: Number(r.uncollected_tests) === 0,
        collectedAt: r.collected_at, collectedBy: r.collected_by_name,
      })),
    });
  } catch (err) { next(err); }
});

router.post('/phlebotomy/:caseId/collect', requirePermission('Phlebotomy'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[c]] = await conn.query(
      'SELECT id, status, case_id, home_sample_collection, collected_at FROM cases WHERE (id = ? OR case_id = ?) AND lab_id = ? FOR UPDATE',
      [req.params.caseId, req.params.caseId, labIdOf(req)],
    );
    if (!c) { await conn.rollback(); return notFound(res, 'Case not found.'); }
    if (c.status !== 'PENDING') { await conn.rollback(); return bad(res, 'Case closed.'); }
    const {lineId,action,reason} = req.body || {};
    const [[line]] = await conn.query(
      `SELECT ct.*,EXISTS(SELECT 1 FROM case_results WHERE case_test_id=ct.id) AS has_results
       FROM case_tests ct WHERE ct.case_id=? AND ct.id=? FOR UPDATE`,[c.id,lineId || 0]);
    const transitions = {WAITING:['COLLECTED'],COLLECTED:['RECEIVED','REJECTED'],REJECTED:['COLLECTED'],RECEIVED:['REJECTED']};
    if (!line || line.has_results || line.result_value != null || !transitions[line.sample_state]?.includes(action) ||
        (action==='REJECTED' && !String(reason || '').trim())) {
      await conn.rollback(); return bad(res,'Invalid sample transition, missing reason or results already entered.');
    }
    const events = (typeof line.sample_events === 'string' ? JSON.parse(line.sample_events) : line.sample_events) || [];
    const sampleId = action==='COLLECTED' ? require('node:crypto').randomUUID() : events.at(-1)?.sampleId || 'legacy-'+line.id;
    events.push({sampleId,action,reason:String(reason || '').trim().slice(0,500),operatorId:req.user.id,at:new Date().toISOString()});
    await conn.query('UPDATE case_tests SET sample_state=?,sample_events=?,is_collected=? WHERE id=?',
      [action,JSON.stringify(events),['COLLECTED','RECEIVED'].includes(action)?1:0,line.id]);
    await writeCaseTestsOutboxForCase(conn,c.id);
    if (action==='COLLECTED') await conn.query('UPDATE cases SET collected_by=?,collected_at=NOW() WHERE id=?',[req.user.id,c.id]);
    await writeCaseOutbox(conn, c.id, 'UPDATE');
    await conn.commit();
    res.json({ message: `Sample ${action.toLowerCase()} for case ${c.case_id}.`, caseId: c.case_id });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

// ---- refunds ---------------------------------------------------------------
// Refund a paid case (partial or full). The refundable amount is what the
// patient has currently paid (paid + due_paid) — earlier refunds already
// reduced those figures, so they are not subtracted again.
// The refund reduces paid first, then due_paid, and raises the balance by
// the same amount; the case totals (total/discount/net) do not change.
// Every refund is recorded in case_refunds and in the audit log, and the
// Account Reports Workload tab shows it in its Refund column.

router.get('/cases/:id/refunds', requireAnyPermission('Search', 'Reception'), async (req, res, next) => {
  try {
    const [[c]] = await pool.query('SELECT id, case_id, total, net, paid, due_paid, balance FROM cases WHERE (id = ? OR case_id = ?) AND lab_id = ?', [req.params.id, req.params.id, labIdOf(req)]);
    if (!c) return notFound(res, 'Case not found.');
    const [rows] = await pool.query(
      `SELECT r.*, o.name AS refunded_by_name FROM case_refunds r
       LEFT JOIN operators o ON o.id = r.refunded_by WHERE r.case_id = ? ORDER BY r.created_at DESC, r.id DESC`,
      [c.id],
    );
    const [[sum]] = await pool.query('SELECT COALESCE(SUM(amount), 0) AS total FROM case_refunds WHERE case_id = ?', [c.id]);
    res.json({
      case: { id: c.id, caseId: c.case_id, total: money(c.total), net: money(c.net), paid: money(c.paid), duePaid: money(c.due_paid), balance: money(c.balance) },
      totalRefunded: money(sum.total),
      // Refundable = currently paid (paid + due_paid); earlier refunds
      // already reduced those figures, so they are not subtracted again.
      refundable: round2(Number(c.paid) + Number(c.due_paid)),
      refunds: rows.map((r) => ({ id: r.id, amount: money(r.amount), paymentMode: r.payment_mode, reason: r.reason, refundedBy: r.refunded_by_name, createdAt: r.created_at })),
    });
  } catch (err) { next(err); }
});

router.post('/cases/:id/refund', requireAnyPermission('Search', 'Reception'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const amount = num(req.body?.amount);
    const mode = req.body?.paymentMode || 'Cash';
    const PAYMENT_MODES = ['Cash', 'Bank', 'JazzCash', 'Easypaisa', 'Bank Account', 'Card', 'Cheque', 'Online'];
    if (amount === null || amount <= 0) return bad(res, 'Refund amount must be greater than 0.');
    if (!PAYMENT_MODES.includes(mode)) return bad(res, `Payment mode must be one of: ${PAYMENT_MODES.join(', ')}.`);
    await conn.beginTransaction();
    const [[c]] = await conn.query(
      'SELECT id, case_id, status, total, net, paid, due_paid, balance FROM cases WHERE (id = ? OR case_id = ?) AND lab_id = ? FOR UPDATE',
      [req.params.id, req.params.id, labIdOf(req)],
    );
    if (!c) { await conn.rollback(); return notFound(res, 'Case not found.'); }
    if (c.status === 'CANCELLED') { await conn.rollback(); return bad(res, 'A cancelled case cannot be refunded.'); }
    // Refundable = what the patient has currently paid (paid + due_paid).
    // NOTE: do NOT subtract refunds already made here — paid/due_paid
    // were already reduced by each earlier refund, so subtracting again
    // would double-count and block legitimate full refunds.
    const [[sum]] = await conn.query('SELECT COALESCE(SUM(amount), 0) AS total FROM case_refunds WHERE case_id = ?', [c.id]);
    const refundable = round2(Number(c.paid) + Number(c.due_paid));
    if (round2(amount) > refundable) {
      await conn.rollback();
      return bad(res, `Refund (Rs ${round2(amount).toFixed(2)}) cannot be more than the refundable amount (Rs ${refundable.toFixed(2)}).`);
    }
    // Reduce paid first, then due_paid; balance rises by the refund.
    let remaining = round2(amount);
    const paidFrom = Math.min(Number(c.paid), remaining);
    remaining = round2(remaining - paidFrom);
    const duePaidFrom = Math.min(Number(c.due_paid), remaining);
    const newPaid = round2(Number(c.paid) - paidFrom);
    const newDuePaid = round2(Number(c.due_paid) - duePaidFrom);
    const newBalance = round2(Number(c.net) - newPaid - newDuePaid);
    await conn.query(
      'INSERT INTO case_refunds (case_id, amount, payment_mode, reason, refunded_by) VALUES (?,?,?,?,?)',
      [c.id, round2(amount), mode, req.body?.reason ? String(req.body.reason).trim() : null, req.user.id],
    );
    await conn.query('UPDATE cases SET paid = ?, due_paid = ?, balance = ? WHERE id = ?', [newPaid, newDuePaid, newBalance, c.id]);
    await writeCaseOutbox(conn, c.id, 'UPDATE');
    await audit(conn, labIdOf(req), req.user.id, 'case.refund', 'case', c.id,
      `Refund Rs ${round2(amount).toFixed(2)} (${mode}) on case ${c.case_id}${req.body?.reason ? ` — ${String(req.body.reason).trim()}` : ''}. Paid ${Number(c.paid)} -> ${newPaid}, Due Paid ${Number(c.due_paid)} -> ${newDuePaid}, Balance -> ${newBalance}.`);
    await conn.commit();
    res.json({
      message: `Refund of Rs ${round2(amount).toFixed(2)} recorded successfully.`,
      caseId: c.case_id, total: money(c.total), net: money(c.net),
      paid: newPaid, duePaid: newDuePaid, balance: newBalance,
      totalRefunded: round2(Number(sum.total) + amount),
      refundable: round2(refundable - amount),
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

// ---- SMS / email settings ------------------------------------------------
// §7 defect 11: the original had no SMS/email configuration screen at all
// (only WhatsApp). Settings are saved per lab. Credentials are stored only
// when the lab enters them and are NEVER returned by any endpoint.
// Test-send never reports a fake success:
//  * SMS with no provider / no credentials -> "not configured".
//  * SMS Twilio with credentials -> a real Twilio Messages API call is
//    attempted and its real result is reported.
//  * Email SMTP -> a real TCP connect to the SMTP host:port is attempted
//    and reachability is reported; no test email is sent, because this
//    server bundles no SMTP send client — sending stays disabled until a
//    provider is wired up (see the response message).
//  * Any other provider -> "configured but test-send is not supported".

const SMS_PROVIDERS = ['None', 'Twilio'];
const EMAIL_PROVIDERS = ['None', 'SMTP'];

function notificationPublic(r) {
  if (!r) {
    return {
      smsEnabled: false, smsProvider: 'None', smsSenderId: null, smsConfigured: false,
      smsWelcomeTemplate: null, smsReportReadyTemplate: null,
      emailEnabled: false, emailProvider: 'None', smtpHost: null, smtpPort: null,
      smtpUsername: null, emailFrom: null, emailConfigured: false,
      emailWelcomeTemplate: null, emailReportReadyTemplate: null,
    };
  }
  return {
    smsEnabled: r.sms_enabled === 1, smsProvider: r.sms_provider, smsSenderId: r.sms_sender_id,
    smsConfigured: Boolean(r.sms_api_key),
    smsWelcomeTemplate: r.sms_welcome_template, smsReportReadyTemplate: r.sms_report_ready_template,
    emailEnabled: r.email_enabled === 1, emailProvider: r.email_provider,
    smtpHost: r.smtp_host, smtpPort: r.smtp_port, smtpUsername: r.smtp_username,
    emailFrom: r.email_from,
    emailConfigured: Boolean(r.smtp_host && r.smtp_port),
    emailWelcomeTemplate: r.email_welcome_template, emailReportReadyTemplate: r.email_report_ready_template,
  };
}

router.get('/notification-settings', requirePermission('Setting'), async (req, res, next) => {
  try {
    const [[row]] = await pool.query('SELECT * FROM notification_settings WHERE lab_id = ?', [labIdOf(req)]);
    res.json(notificationPublic(row));
  } catch (err) { next(err); }
});

router.put('/notification-settings', requirePermission('Setting'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (b.smsProvider && !SMS_PROVIDERS.includes(b.smsProvider)) return bad(res, `SMS Provider must be one of: ${SMS_PROVIDERS.join(', ')}.`);
    if (b.emailProvider && !EMAIL_PROVIDERS.includes(b.emailProvider)) return bad(res, `Email Provider must be one of: ${EMAIL_PROVIDERS.join(', ')}.`);
    if (b.emailFrom && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.emailFrom)) return bad(res, 'Email From address is not valid.');
    if (b.smtpPort !== undefined && b.smtpPort !== null && b.smtpPort !== '') {
      const p = num(b.smtpPort);
      if (p === null || p <= 0 || p > 65535) return bad(res, 'SMTP Port must be between 1 and 65535.');
    }
    const fields = {
      sms_enabled: b.smsEnabled ? 1 : 0,
      sms_provider: b.smsProvider || 'None',
      sms_sender_id: b.smsSenderId || null,
      sms_welcome_template: b.smsWelcomeTemplate || null,
      sms_report_ready_template: b.smsReportReadyTemplate || null,
      email_enabled: b.emailEnabled ? 1 : 0,
      email_provider: b.emailProvider || 'None',
      smtp_host: b.smtpHost || null,
      smtp_port: b.smtpPort ? Math.trunc(num(b.smtpPort)) : null,
      smtp_username: b.smtpUsername || null,
      email_from: b.emailFrom || null,
      email_welcome_template: b.emailWelcomeTemplate || null,
      email_report_ready_template: b.emailReportReadyTemplate || null,
    };
    // Credentials are write-only: only overwrite when a new value is sent.
    // An empty string clears the stored credential.
    if (b.smsApiKey !== undefined) fields.sms_api_key = b.smsApiKey ? String(b.smsApiKey) : null;
    if (b.smsApiSecret !== undefined) fields.sms_api_secret = b.smsApiSecret ? String(b.smsApiSecret) : null;
    if (b.smtpPassword !== undefined) fields.smtp_password = b.smtpPassword ? String(b.smtpPassword) : null;
    const cols = Object.keys(fields);
    await pool.query(
      `INSERT INTO notification_settings (lab_id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})
       ON DUPLICATE KEY UPDATE ${cols.map((c) => `${c} = VALUES(${c})`).join(', ')}`,
      [labIdOf(req), ...cols.map((c) => fields[c])],
    );
    const [[row]] = await pool.query('SELECT * FROM notification_settings WHERE lab_id = ?', [labIdOf(req)]);
    res.json({ message: 'Notification settings saved successfully.', settings: notificationPublic(row) });
  } catch (err) { next(err); }
});

router.post('/notification-settings/test', requirePermission('Setting'), async (req, res, next) => {
  try {
    const channel = req.body?.channel === 'email' ? 'email' : 'sms';
    const to = String(req.body?.to || '').trim();
    const message = String(req.body?.message || 'Test message from TayyahLab Pro.').trim();
    if (!to) return bad(res, channel === 'sms' ? 'A destination phone number is required for the test SMS.' : 'A destination email address is required for the test email.');
    const [[s]] = await pool.query('SELECT * FROM notification_settings WHERE lab_id = ?', [labIdOf(req)]);
    if (channel === 'sms') {
      if (!s || s.sms_provider === 'None' || !s.sms_api_key || !s.sms_api_secret) {
        return res.json({ configured: false, sent: false, message: 'SMS is not configured: choose an SMS provider and enter its credentials first. No message was sent.' });
      }
      if (s.sms_provider === 'Twilio') {
        if (!s.sms_sender_id) return res.json({ configured: false, sent: false, message: 'Twilio is configured but no Sender (From) number is set. No message was sent.' });
        try {
          const auth = Buffer.from(`${s.sms_api_key}:${s.sms_api_secret}`).toString('base64');
          const params = new URLSearchParams({ To: to, From: s.sms_sender_id, Body: message });
          const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(s.sms_api_key)}/Messages.json`, {
            method: 'POST', headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params, signal: AbortSignal.timeout(10000),
          });
          const out = await r.json().catch(() => ({}));
          if (!r.ok) return res.json({ configured: true, sent: false, message: `Twilio rejected the test SMS (HTTP ${r.status}): ${out.message || 'check the Account SID, Auth Token and From number.'}` });
          return res.json({ configured: true, sent: true, message: `Test SMS sent via Twilio (SID ${out.sid}).`, messageId: out.sid || null });
        } catch (e) {
          return res.json({ configured: true, sent: false, message: `Could not reach Twilio to send the test SMS: ${e.message}. No message was sent.` });
        }
      }
      return res.json({ configured: true, sent: false, message: `SMS provider "${s.sms_provider}" is configured, but test-send is not implemented for it. No message was sent.` });
    }
    // Email channel.
    if (!s || s.email_provider === 'None' || !s.smtp_host || !s.smtp_port) {
      return res.json({ configured: false, sent: false, message: 'Email is not configured: choose SMTP and enter the SMTP host and port first. No email was sent.' });
    }
    const reachable = await new Promise((resolve) => {
      const sock = net.connect({ host: s.smtp_host, port: Number(s.smtp_port), timeout: 5000 });
      sock.once('connect', () => { sock.destroy(); resolve(true); });
      sock.once('timeout', () => { sock.destroy(); resolve(false); });
      sock.once('error', () => resolve(false));
    });
    if (!reachable) {
      return res.json({ configured: true, sent: false, message: `SMTP server ${s.smtp_host}:${s.smtp_port} could not be reached (connection refused or timed out). No email was sent.` });
    }
    return res.json({
      configured: true, sent: false,
      message: `SMTP server ${s.smtp_host}:${s.smtp_port} is reachable, but no test email was sent: this server does not bundle an SMTP send client, so email sending stays disabled until a provider is wired up. Update the SMTP credentials and try again once sending is enabled.`,
    });
  } catch (err) { next(err); }
});

// ---- backup / restore ------------------------------------------------------
// §7 defect 12: the original had no backup screen. Backup is a real
// mysqldump of this lab's database, downloaded as a .sql file. Restore
// validates the uploaded SQL (known tables only, dangerous statements
// rejected) and only applies it after the caller confirms — the frontend
// asks for confirmation before calling with confirm=true.

const KNOWN_TABLES = new Set([
  'labs', 'departments', 'permissions', 'operators', 'operator_permissions',
  'collection_points', 'panels', 'consultants', 'patients', 'tests',
  'panel_test_rates', 'sub_tests', 'test_sequence_history', 'test_packages',
  'package_tests', 'formulas', 'outsource_labs', 'cases', 'case_tests',
  'case_results', 'case_payments', 'inventory_items', 'inventory_transactions',
  'expenses', 'support_tickets', 'signatures', 'case_result_history',
  'sync_outbox', 'sync_log', 'vendors', 'ticket_replies', 'analysers',
  'analyser_imports', 'case_refunds', 'audit_log', 'notification_settings',
  'schema_migrations',
]);

function dumpEnv() {
  // Credentials travel in the child process environment, never on a
  // command line (which would be visible in the process list).
  return { ...process.env, MYSQL_PWD: config.db.password };
}

router.get('/backup/download', requirePermission('Admin Panel'), async (req, res, next) => {
  const tmp = path.join(os.tmpdir(), `tayyahlab-backup-${Date.now()}.sql`);
  const out = fs.createWriteStream(tmp);
  const child = spawn('mysqldump', [
    `--host=${config.db.host}`, `--port=${String(config.db.port)}`, `--user=${config.db.user}`,
    '--single-transaction', '--no-tablespaces', config.db.database,
  ], { env: dumpEnv() });
  child.stdout.pipe(out);
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  let handled = false;
  child.on('error', (e) => {
    if (handled) return;
    handled = true;
    out.destroy();
    fs.unlink(tmp, () => {});
    next(new Error(`mysqldump could not start: ${e.message}`));
  });
  child.on('close', (code) => {
    if (handled) return;
    handled = true;
    out.end(async () => {
      if (code !== 0) {
        fs.unlink(tmp, () => {});
        return res.status(500).json({ error: 'Backup failed', message: `mysqldump exited with code ${code}: ${stderr.trim().slice(0, 500) || 'unknown error'}` });
      }
      try {
        const st = fs.statSync(tmp);
        await audit(pool, labIdOf(req), req.user.id, 'backup.download', 'database', null, `Backup downloaded (${st.size} bytes).`);
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        res.setHeader('Content-Type', 'application/sql');
        res.setHeader('Content-Disposition', `attachment; filename="tayyahlab-backup-${stamp}.sql"`);
        res.setHeader('Content-Length', st.size);
        fs.createReadStream(tmp).pipe(res).on('close', () => fs.unlink(tmp, () => {}));
      } catch (e) {
        fs.unlink(tmp, () => {});
        next(e);
      }
    });
  });
});

// Validate a restore file before anything is applied. Returns an error
// string, or null when the file looks like one of our own dumps.
function validateRestoreSql(sql) {
  if (!sql || sql.length < 100) return 'The file is too small to be a database backup.';
  const stripped = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/#[^\r\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  const blocked = [
    'drop database', 'drop table', 'create database', 'truncate ', 'delete ', 'update ',
    'replace ', 'grant ', 'revoke ', 'create user', 'alter user', 'drop user', 'alter table',
    'create trigger', 'create procedure', 'create function', 'create event', 'set global',
    'load_file', 'into outfile', 'into dumpfile', 'system ', 'flush privileges',
  ];
  for (const b of blocked) {
    if (stripped.includes(b)) return `Restore rejected: the file contains a forbidden statement ("${b.trim()}"). Only table data from a TayyahLab Pro backup may be restored.`;
  }
  const created = [...sql.matchAll(/create table (?:if not exists )?`?([a-z_]+)`?/gi)].map((m) => m[1].toLowerCase());
  const inserted = [...sql.matchAll(/insert into `?([a-z_]+)`?/gi)].map((m) => m[1].toLowerCase());
  const unknown = [...new Set([...created, ...inserted])].filter((t) => !KNOWN_TABLES.has(t));
  if (unknown.length > 0) return `Restore rejected: the file references unknown table(s): ${unknown.join(', ')}. Only TayyahLab Pro tables may be restored.`;
  if (created.length === 0 && inserted.length === 0) return 'Restore rejected: the file contains no CREATE TABLE or INSERT statements for known tables.';
  return null;
}

router.post('/backup/restore', requirePermission('Admin Panel'), (req, res, next) => {
  upload.single('file')(req, res, async (err) => {
    if (err) return bad(res, err.message || 'SQL upload failed. Max 50 MB.');
    try {
      if (!req.file) return bad(res, 'Choose a .sql backup file to restore.');
      if (req.body?.confirm !== 'true' && req.body?.confirm !== true) {
        return bad(res, 'Restore is destructive: it replaces the current database. Confirm the restore to proceed (confirm=true).');
      }
      const sql = req.file.buffer.toString('utf8');
      const problem = validateRestoreSql(sql);
      if (problem) return bad(res, problem);
      const tmp = path.join(os.tmpdir(), `tayyahlab-restore-${Date.now()}.sql`);
      fs.writeFileSync(tmp, sql);
      const child = spawn('mysql', [
        `--host=${config.db.host}`, `--port=${String(config.db.port)}`, `--user=${config.db.user}`,
        config.db.database,
      ], { env: dumpEnv() });
      const input = fs.createReadStream(tmp);
      input.pipe(child.stdin);
      let stderr = '';
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      let restoreHandled = false;
      child.on('error', (e) => {
        if (restoreHandled) return;
        restoreHandled = true;
        fs.unlink(tmp, () => {});
        next(new Error(`mysql client could not start: ${e.message}`));
      });
      child.on('close', async (code) => {
        if (restoreHandled) return;
        restoreHandled = true;
        fs.unlink(tmp, () => {});
        if (code !== 0) {
          return res.status(500).json({ error: 'Restore failed', message: `mysql exited with code ${code}: ${stderr.trim().slice(0, 800) || 'unknown error'}. The database may be partially restored — restore a known-good backup and check the data.` });
        }
        await audit(pool, labIdOf(req), req.user.id, 'backup.restore', 'database', null, `Database restored from uploaded backup (${req.file.originalname}, ${req.file.size} bytes).`);
        res.json({ message: 'Backup restored successfully. Please sign in again if your session was affected.' });
      });
    } catch (e) { next(e); }
  });
});

// ---- consultants -----------------------------------------------------------
// §3.7 References/Consultants: the screen existed in the original but its
// save was blocked by the demo limitation, and it was missing from this
// rebuild's sidebar. Full CRUD here (share % or fixed per test).

function consultantRow(r) {
  return {
    id: r.id, name: r.name, mobile: r.mobile, address: r.address,
    shareType: r.share_type, shareValue: r.share_value === null ? null : Number(r.share_value),
    isActive: r.is_active === 1,
  };
}

router.get('/consultants', requireAnyPermission('Consultant', 'Reception', 'Search'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const where = ['lab_id = ?'];
    const params = [labIdOf(req)];
    if (q) { where.push('(name LIKE ? OR mobile LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    const [rows] = await pool.query(`SELECT * FROM consultants WHERE ${where.join(' AND ')} ORDER BY name`, params);
    res.json({ consultants: rows.map(consultantRow) });
  } catch (err) { next(err); }
});

router.post('/consultants', requirePermission('Consultant'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) return bad(res, 'Consultant Name is required.');
    if (b.shareType && !['Percentage', 'Fixed'].includes(b.shareType)) return bad(res, 'Share Type must be Percentage or Fixed.');
    const share = b.shareValue === undefined || b.shareValue === '' || b.shareValue === null ? null : num(b.shareValue);
    if (share !== null && (share < 0 || (b.shareType === 'Percentage' && share > 100))) {
      return bad(res, 'Share must be 0 or more (and at most 100 for Percentage).');
    }
    const [ins] = await pool.query(
      'INSERT INTO consultants (lab_id, name, mobile, address, share_type, share_value, is_active) VALUES (?,?,?,?,?,?,?)',
      [labIdOf(req), String(b.name).trim(), b.mobile || null, b.address || null,
       b.shareType || null, share, b.isActive === false ? 0 : 1],
    );
    const [[row]] = await pool.query('SELECT * FROM consultants WHERE id = ?', [ins.insertId]);
    res.status(201).json(consultantRow(row));
  } catch (err) { next(err); }
});

router.put('/consultants/:id', requirePermission('Consultant'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const id = Number(req.params.id);
    const [[existing]] = await pool.query('SELECT * FROM consultants WHERE id = ? AND lab_id = ?', [id, labIdOf(req)]);
    if (!existing) return notFound(res, 'Consultant not found.');
    const fields = [];
    const params = [];
    if (b.name !== undefined) { if (!String(b.name).trim()) return bad(res, 'Consultant Name is required.'); fields.push('name = ?'); params.push(String(b.name).trim()); }
    if (b.mobile !== undefined) { fields.push('mobile = ?'); params.push(b.mobile || null); }
    if (b.address !== undefined) { fields.push('address = ?'); params.push(b.address || null); }
    if (b.shareType !== undefined) { if (b.shareType && !['Percentage', 'Fixed'].includes(b.shareType)) return bad(res, 'Share Type must be Percentage or Fixed.'); fields.push('share_type = ?'); params.push(b.shareType || null); }
    if (b.shareValue !== undefined) {
      const share = b.shareValue === '' || b.shareValue === null ? null : num(b.shareValue);
      const type = b.shareType !== undefined ? b.shareType : existing.share_type;
      if (share !== null && (share < 0 || (type === 'Percentage' && share > 100))) return bad(res, 'Share must be 0 or more (and at most 100 for Percentage).');
      fields.push('share_value = ?'); params.push(share);
    }
    if (b.isActive !== undefined) { fields.push('is_active = ?'); params.push(b.isActive ? 1 : 0); }
    if (fields.length === 0) return bad(res, 'Nothing to update.');
    params.push(id, labIdOf(req));
    await pool.query(`UPDATE consultants SET ${fields.join(', ')} WHERE id = ? AND lab_id = ?`, params);
    const [[row]] = await pool.query('SELECT * FROM consultants WHERE id = ?', [id]);
    res.json(consultantRow(row));
  } catch (err) { next(err); }
});

router.delete('/consultants/:id', requirePermission('Consultant'), async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM consultants WHERE id = ? AND lab_id = ?', [Number(req.params.id), labIdOf(req)]);
    if (r.affectedRows === 0) return notFound(res, 'Consultant not found.');
    res.json({ message: 'Consultant deleted successfully.' });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED') {
      return bad(res, 'This consultant is used by existing cases and cannot be deleted. Deactivate them instead.');
    }
    next(err);
  }
});

// ---- delete lab data -------------------------------------------------------
// Appendix A: /delete-lab-data redirected to "Coming Soon" in the original
// and no deletion UI existed. It is a REAL screen here: an Admin-only,
// explicitly confirmed purge of the lab's own data (audit-logged). The
// scope is chosen up front; operators, lab settings and the lab itself are
// never deleted, so the lab can always sign back in afterwards.

router.get('/delete-lab-data/summary', requirePermission('Admin Panel'), async (req, res, next) => {
  try {
    const labId = labIdOf(req);
    const counts = {};
    for (const [key, sql] of [
      ['cases', 'SELECT COUNT(*) AS n FROM cases WHERE lab_id = ?'],
      ['patients', 'SELECT COUNT(*) AS n FROM patients WHERE id IN (SELECT patient_id FROM cases WHERE lab_id = ?)'],
      ['payments', 'SELECT COUNT(*) AS n FROM case_payments WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?)'],
      ['refunds', 'SELECT COUNT(*) AS n FROM case_refunds WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?)'],
      ['expenses', 'SELECT COUNT(*) AS n FROM expenses WHERE lab_id = ?'],
      ['inventoryItems', 'SELECT COUNT(*) AS n FROM inventory_items WHERE lab_id = ?'],
      ['tickets', 'SELECT COUNT(*) AS n FROM support_tickets WHERE lab_id = ?'],
      ['vendors', 'SELECT COUNT(*) AS n FROM vendors WHERE lab_id = ?'],
      ['analysers', 'SELECT COUNT(*) AS n FROM analysers WHERE lab_id = ?'],
    ]) {
      const [[row]] = await pool.query(sql, [labId]);
      counts[key] = Number(row.n);
    }
    res.json({ counts });
  } catch (err) { next(err); }
});

router.post('/delete-lab-data', requirePermission('Admin Panel'), async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body || {};
    const scope = b.scope === 'all' ? 'all' : b.scope === 'clinical' ? 'clinical' : null;
    if (!scope) return bad(res, 'Scope must be "clinical" (cases, patients, payments, refunds) or "all" (clinical data plus expenses, inventory, tickets, vendors, analysers).');
    if (String(b.confirmText || '').trim() !== 'DELETE') {
      return bad(res, 'Type DELETE in the confirmation box to confirm this permanent deletion.');
    }
    const [[lab]] = await conn.query('SELECT name FROM labs WHERE id = ?', [labIdOf(req)]);
    if (String(b.labName || '').trim() !== (lab?.name || '')) {
      return bad(res, `Type the lab name exactly ("${lab?.name || ''}") to confirm.`);
    }
    await conn.beginTransaction();
    const labId = labIdOf(req);
    const [labPatients] = await conn.query('SELECT DISTINCT patient_id FROM cases WHERE lab_id = ?', [labId]);
    const labPatientIds = labPatients.map((r) => r.patient_id);
    // Clear outbox rows for this lab's clinical entities before deleting them.
    await conn.query(`DELETE FROM sync_outbox WHERE entity = 'cases' AND entity_id IN (SELECT id FROM cases WHERE lab_id = ?)`, [labId]);
    await conn.query(`DELETE FROM sync_outbox WHERE entity = 'case_tests' AND entity_id IN (SELECT id FROM case_tests WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?))`, [labId]);
    await conn.query(`DELETE FROM sync_outbox WHERE entity = 'case_results' AND entity_id IN (SELECT id FROM case_results WHERE case_test_id IN (SELECT id FROM case_tests WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?)))`, [labId]);
    await conn.query(`DELETE FROM sync_outbox WHERE entity = 'case_payments' AND entity_id IN (SELECT id FROM case_payments WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?))`, [labId]);
    // Clinical data first (children before parents).
    await conn.query('DELETE FROM case_results WHERE case_test_id IN (SELECT id FROM case_tests WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?))', [labId]);
    await conn.query('DELETE FROM case_result_history WHERE case_test_id IN (SELECT id FROM case_tests WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?))', [labId]);
    await conn.query('DELETE FROM case_tests WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?)', [labId]);
    await conn.query('DELETE FROM case_payments WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?)', [labId]);
    await conn.query('DELETE FROM case_refunds WHERE case_id IN (SELECT id FROM cases WHERE lab_id = ?)', [labId]);
    const [caseDel] = await conn.query('DELETE FROM cases WHERE lab_id = ?', [labId]);
    // Only remove patients that belonged to this lab's deleted cases and have no cases left in any lab.
    if (labPatientIds.length > 0) {
      await conn.query(
        'DELETE FROM patients WHERE id IN (?) AND id NOT IN (SELECT patient_id FROM cases)',
        [labPatientIds],
      );
    }
    if (scope === 'all') {
      await conn.query('DELETE FROM inventory_transactions WHERE inventory_item_id IN (SELECT id FROM inventory_items WHERE lab_id = ?)', [labId]);
      await conn.query('DELETE FROM inventory_items WHERE lab_id = ?', [labId]);
      await conn.query('DELETE FROM ticket_replies WHERE ticket_id IN (SELECT id FROM support_tickets WHERE lab_id = ?)', [labId]);
      await conn.query('DELETE FROM support_tickets WHERE lab_id = ?', [labId]);
      await conn.query('DELETE FROM expenses WHERE lab_id = ?', [labId]);
      await conn.query('DELETE FROM vendors WHERE lab_id = ?', [labId]);
      await conn.query('DELETE FROM analyser_imports WHERE lab_id = ?', [labId]);
      await conn.query('DELETE FROM analysers WHERE lab_id = ?', [labId]);
    }
    await audit(conn, labId, req.user.id, 'lab-data.delete', 'lab', labId,
      `Lab data deleted (scope: ${scope}). ${caseDel.affectedRows} case(s) removed.`);
    await conn.commit();
    res.json({ message: `Lab data deleted (${scope} scope): ${caseDel.affectedRows} case(s) removed. This cannot be undone — restore a backup if you need the data back.` });
  } catch (err) {
    await conn.rollback().catch(() => {});
    next(err);
  } finally { conn.release(); }
});

// ---- subscription ----------------------------------------------------------
// Appendix A: /subscription-expired redirected to /home because the demo
// subscription was active. It is a REAL screen here: the current
// subscription status for this lab. This build has no subscription expiry
// configured (self-hosted, no vendor subscription), so the status is
// Active with no expiry date — stated plainly, not invented.

router.get('/subscription', requirePermission('Dashboard'), async (req, res, next) => {
  try {
    const [[lab]] = await pool.query('SELECT id, name, created_at FROM labs WHERE id = ?', [labIdOf(req)]);
    res.json({
      labName: lab?.name || 'Tayyaba Medical Centre & Clinical Laboratory',
      status: 'Active',
      expiresAt: null,
      message: 'No subscription expiry is configured for this installation (self-hosted licence). The subscription is active.',
      installedSince: lab?.created_at || null,
    });
  } catch (err) { next(err); }
});

// ---- audit log (read-only) -------------------------------------------------

router.get('/audit-log', requirePermission('Admin Panel'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.*, o.name AS operator_name FROM audit_log a
       LEFT JOIN operators o ON o.id = a.operator_id
       WHERE a.lab_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 100`,
      [labIdOf(req)],
    );
    res.json({
      entries: rows.map((r) => ({
        id: r.id, action: r.action, entity: r.entity, entityId: r.entity_id,
        details: r.details, operator: r.operator_name, createdAt: r.created_at,
      })),
    });
  } catch (err) { next(err); }
});

module.exports = router;
