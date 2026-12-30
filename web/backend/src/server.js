// API entry point: Express + helmet headers, CORS, JSON parsing,
// /api/v3/Auth/* (env-url, login) and /api/v2/* (authenticated data APIs).
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const config = require('./config');
const { checkDb } = require('./db');
const { errorHandler, notFound } = require('./middleware/errorHandler');
const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const clinicalRoutes = require('./routes/clinical');
const reportsRoutes = require('./routes/reports');
const adminRoutes = require('./routes/admin');
const phase5Routes = require('./routes/phase5');
const syncRoutes = require('./routes/sync');
const agentUpdatesRoutes = require('./routes/agent-updates');
const path = require('path');

const app = express();
app.set('trust proxy', 1);

// Simple in-memory rate limiter for login attempts (prevents brute force).
const loginBuckets = new Map();
function loginRateLimit(req, res, next) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 30;
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const entry = loginBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    loginBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return next();
  }
  entry.count += 1;
  if (entry.count > maxAttempts) {
    return res.status(429).json({ error: 'Too Many Requests', message: 'Too many login attempts. Please try again in a few minutes.' });
  }
  return next();
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of loginBuckets) {
    if (now > entry.resetAt) loginBuckets.delete(ip);
  }
}, 5 * 60 * 1000).unref();

app.use(helmet());
app.use(cors({ origin: config.corsOrigins, credentials: true }));
app.use(express.json({ limit: '5mb' }));

// Health check (no auth) — used by deployment checks and the runbook.
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/v3/Auth/login', loginRateLimit);
app.use('/api/v2/change-password', loginRateLimit);
app.use('/api/v3/Auth', authRoutes);
app.use('/api/v2/agent-updates', agentUpdatesRoutes);
app.use('/api/v2', reportsRoutes);
  app.use('/api/v2', dashboardRoutes);
app.use('/api/v2', clinicalRoutes);
app.use('/api/v2', adminRoutes);
app.use('/api/v2', phase5Routes);
app.use('/api/v2', syncRoutes);

// Uploaded files (lab logo, doctor signature images) — served read-only.
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

app.use(notFound);
app.use(errorHandler);

process.on('unhandledRejection', (reason) => {
  // eslint-disable-next-line no-console
  console.error('Unhandled Promise Rejection:', reason);
});

async function startServer() {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await checkDb();
      app.listen(config.port, () => {
        // eslint-disable-next-line no-console
        console.log(`LIMS API listening on http://localhost:${config.port} (${config.env})`);
      });
      return;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`DB connection attempt ${attempt}/${maxAttempts} failed:`, err.message);
      if (attempt === maxAttempts) {
        // eslint-disable-next-line no-console
        console.error('Cannot reach MySQL. Start MariaDB/MySQL or check .env (DB_*).');
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

void startServer();
