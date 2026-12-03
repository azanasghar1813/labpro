// LabPro Unified Local Agent Server:
//   1. Printing Agent on 127.0.0.1:59160
//   2. Local Offline API on 127.0.0.1:4001 (+ /agent/sync-status, /agent/sync-now)
//   3. Background Two-Way Sync Worker every SYNC_INTERVAL_MS (default 30s)
const fs = require('fs');
const path = require('path');
const envCandidates = [
  path.join(__dirname, '..', '.env'),
  path.join(process.resourcesPath || '', '.env'),
  path.join(process.env.APPDATA || '', 'LabPro Agent', '.env'),
].filter((p) => p && fs.existsSync(p));
require('dotenv').config(envCandidates[0] ? { path: envCandidates[0] } : undefined);

// Ensure local offline defaults before loading backend config.
process.env.PORT = process.env.PORT || '4001';
process.env.DB_NAME = process.env.DB_NAME || process.env.LOCAL_DB_NAME || 'lims_local';
process.env.DB_SSL = process.env.DB_SSL || 'false';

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

const SYNC_INTERVAL_MS = parseInt(process.env.SYNC_INTERVAL_MS || '30000', 10);

const syncState = {
  lastSyncAt: null,
  lastResult: null,
  lastError: null,
  syncing: false,
  pendingOutbox: 0,
};

async function refreshPendingCount() {
  try {
    const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM sync_outbox WHERE synced_at IS NULL');
    syncState.pendingOutbox = Number(row?.n || 0);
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
    syncState.lastError = err.message;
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

  app.use('/api/v3/Auth', authRoutes);
  app.use('/api/v2/agent-updates', agentUpdatesRoutes);
  app.use('/api/v2', dashboardRoutes);
  app.use('/api/v2', clinicalRoutes);
  app.use('/api/v2', reportsRoutes);
  app.use('/api/v2', adminRoutes);
  app.use('/api/v2', phase5Routes);
  app.use('/api/v2', syncRoutes);
  app.use('/uploads', express.static(path.join(backendDir, '..', 'uploads')));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

async function startAgentServices({ renderPdf } = {}) {
  const printApp = createPrintServer({ renderPdf: renderPdf || (async () => Buffer.from('')) });
  const printPort = parseInt(process.env.PRINT_PORT || '59160', 10);
  const printServer = printApp.listen(printPort, '127.0.0.1', () => {
    // eslint-disable-next-line no-console
    console.log(`LabPro Printing Agent listening on http://127.0.0.1:${printPort}`);
  });
  printServer.on('error', (err) => {
    // eslint-disable-next-line no-console
    console.error(`LabPro Printing Agent listen error on :${printPort}:`, err.message);
  });

  let apiServer = null;
  let syncTimer = null;
  try {
    await checkDb();
    const apiApp = createOfflineApiApp();
    apiServer = apiApp.listen(config.port, '127.0.0.1', () => {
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
