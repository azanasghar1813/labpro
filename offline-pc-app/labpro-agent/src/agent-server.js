// LabPro Unified Local Agent Server:
//   1. Printing Agent on 127.0.0.1:59160
//   2. Local Offline API on 127.0.0.1:4001 (+ /agent/sync-status, /agent/sync-now)
//   3. Background Two-Way Sync Worker every SYNC_INTERVAL_MS (default 30s)
const fs = require('fs');
const path = require('path');
const envCandidates = [
  path.join(__dirname, '..', '.env'),
  process.resourcesPath ? path.join(process.resourcesPath, '.env') : null,
  path.join(process.env.APPDATA || '', 'LabPro Agent', '.env'),
].filter((p) => p && fs.existsSync(p));
if (envCandidates[0]) {
  require('dotenv').config({ path: envCandidates[0] });
  // eslint-disable-next-line no-console
  console.log(`Loaded env from ${envCandidates[0]}`);
}

// Ensure local offline defaults before loading backend config.
process.env.PORT = process.env.PORT || '4001';
process.env.DB_HOST = process.env.LOCAL_DB_HOST || process.env.DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.LOCAL_DB_PORT || process.env.DB_PORT || '3306';
process.env.DB_USER = process.env.DB_USER || process.env.LOCAL_DB_USER || 'lims_app';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || process.env.LOCAL_DB_PASSWORD || 'lims_app_dev_pw';
process.env.DB_NAME = process.env.DB_NAME || process.env.LOCAL_DB_NAME || 'lims_local';
process.env.DB_SSL = process.env.DB_SSL || 'false';
for (const key of ['HOST','PORT','NAME','USER','PASSWORD']) {
  const local = 'LOCAL_DB_' + key;
  const db = 'DB_' + key;
  process.env[db] = process.env[local] ?? process.env[db];
  process.env[local] = process.env[db];
}

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const bundledRoot = path.join(process.resourcesPath || '', 'bundled');
const isPackaged = fs.existsSync(bundledRoot);

const backendDir = isPackaged
  ? path.join(bundledRoot, 'backend', 'src')
  : path.join(__dirname, '..', '..', '..', 'web', 'backend', 'src');
const syncModulePath = isPackaged
  ? path.join(bundledRoot, 'offline', 'sync')
  : path.join(__dirname, '..', '..', 'offline', 'sync');
const printServerPath = isPackaged
  ? path.join(bundledRoot, 'printing-agent', 'src', 'server')
  : path.join(__dirname, '..', '..', 'printing-agent', 'src', 'server');

const config = require(path.join(backendDir, 'config'));
const { pool, checkDb } = require(path.join(backendDir, 'db'));
const { errorHandler, notFound } = require(path.join(backendDir, 'middleware', 'errorHandler'));
const authRoutes = require(path.join(backendDir, 'routes', 'auth'));
const dashboardRoutes = require(path.join(backendDir, 'routes', 'dashboard'));
const clinicalRoutes = require(path.join(backendDir, 'routes', 'clinical'));
const reportsRoutes = require(path.join(backendDir, 'routes', 'reports'));
const adminRoutes = require(path.join(backendDir, 'routes', 'admin'));
const phase5Routes = require(path.join(backendDir, 'routes', 'phase5'));
const syncRoutes = require(path.join(backendDir, 'routes', 'sync'));
const agentUpdatesRoutes = require(path.join(backendDir, 'routes', 'agent-updates'));

const { runSyncOnce } = require(syncModulePath);
const { createServer: createPrintServer } = require(printServerPath);

const parsedInterval = parseInt(process.env.SYNC_INTERVAL_MS || '30000', 10);
const SYNC_INTERVAL_MS = Number.isFinite(parsedInterval) && parsedInterval >= 5000 ? parsedInterval : 30000;

const syncState = {
  lastSyncAt: null,
  lastResult: null,
  lastError: null,
  syncing: false,
  pendingOutbox: 0,
  printReady: false,
  apiReady: false,
};

async function refreshPendingCount() {
  try {
    const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM sync_outbox WHERE synced_at IS NULL');
    syncState.pendingOutbox = Number(row?.n || 0);
    const [[issues]] = await pool.query('SELECT COUNT(*) AS n FROM sync_outbox WHERE sync_error IS NOT NULL');
    syncState.reviewCount = Number(issues.n);
  } catch {
    // ignore if local DB is not ready
  }
}

async function performSync() {
  if (syncState.syncing) return syncState;
  syncState.syncing = true;
  try {
    const res = await runSyncOnce();
    syncState.lastSyncAt = new Date().toISOString();
    syncState.lastResult = res;
    syncState.lastError = null;
  } catch (err) {
    const cause = err?.cause?.code || err?.cause?.message || '';
    syncState.lastError = cause ? `${err.message} (${cause})` : err.message;
  } finally {
    syncState.syncing = false;
    await refreshPendingCount();
  }
  return syncState;
}

function createOfflineApiApp() {
  const app = express();
  const corsOrigins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(cors({ origin: corsOrigins.length > 0 ? corsOrigins : true, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', mode: 'offline-agent', pcCode: config.offlinePcCode || null });
  });

  app.get('/agent/sync-status', async (req, res) => {
    await refreshPendingCount();
    res.json(syncState);
  });

  app.post('/agent/sync-now', async (req, res) => {
    const state = await performSync();
    if (state.lastError) return res.status(502).json({ message: state.lastError, ...state });
    res.json({ message: 'Sync complete.', ...state });
  });

  const loginAttempts = new Map();
  app.use('/api/v3/Auth/login', (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || '127.0.0.1';
    const entry = loginAttempts.get(ip);
    if (!entry || now > entry.resetAt) {
      loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
      return next();
    }
    entry.count += 1;
    if (entry.count > 30) {
      return res.status(429).json({ error: 'Too Many Requests', message: 'Too many login attempts. Try again later.' });
    }
    return next();
  });
  app.use('/api/v3/Auth', authRoutes);
  app.use('/api/v2/agent-updates', agentUpdatesRoutes);
  app.use('/api/v2', reportsRoutes);
  app.use('/api/v2', dashboardRoutes);
  app.use('/api/v2', clinicalRoutes);
  app.use('/api/v2', adminRoutes);
  app.use('/api/v2', phase5Routes);
  app.use('/api/v2', syncRoutes);
  app.use('/uploads', express.static(path.join(backendDir, '..', 'uploads')));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

async function startAgentServices({ renderPdf, dataDir } = {}) {
  const resolvedDataDir = dataDir || path.join(__dirname, '..', 'data');
  const printApp = createPrintServer({ renderPdf: renderPdf || null, dataDir: resolvedDataDir });
  const printPort = parseInt(process.env.PRINT_PORT || '59160', 10);
  const printServer = printApp.listen(printPort, '127.0.0.1', () => {
    syncState.printReady = true;
    // eslint-disable-next-line no-console
    console.log(`LabPro Printing Agent listening on http://127.0.0.1:${printPort}`);
  });
  printServer.on('error', (err) => {
    syncState.printReady = false;
    // eslint-disable-next-line no-console
    console.error(`LabPro Printing Agent listen error on :${printPort}:`, err.message);
  });

  let apiServer = null;
  let syncTimer = null;
  try {
    await checkDb();
    const apiApp = createOfflineApiApp();
    apiServer = apiApp.listen(config.port, '127.0.0.1', () => {
      syncState.apiReady = true;
      // eslint-disable-next-line no-console
      console.log(`LabPro Offline API listening on http://127.0.0.1:${config.port} (DB: ${config.db.database})`);
    });
    apiServer.on('error', (err) => {
      // eslint-disable-next-line no-console
      console.error(`LabPro Offline API listen error on :${config.port}:`, err.message);
    });
    void performSync();
    syncTimer = setInterval(() => { void performSync(); }, SYNC_INTERVAL_MS);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`Local DB unavailable (${err.message}); Printing Agent is still active.`);
  }

  return {
    printServer,
    apiServer,
    syncState,
    performSync,
    stop: () => {
      if (syncTimer) clearInterval(syncTimer);
      if (printServer) printServer.close();
      if (apiServer) apiServer.close();
    },
  };
}

if (require.main === module) {
  startAgentServices().catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    process.exit(1);
  });
}

module.exports = { startAgentServices };
