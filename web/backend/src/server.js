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

app.use(helmet());
app.use(cors({ origin: config.corsOrigins, credentials: true }));
app.use(express.json({ limit: '1mb' }));

// Health check (no auth) — used by deployment checks and the runbook.
app.get('/health', (req, res) => res.json({ status: 'ok', env: config.env }));

app.use('/api/v3/Auth', authRoutes);
app.use('/api/v2/agent-updates', agentUpdatesRoutes);
app.use('/api/v2', dashboardRoutes);
app.use('/api/v2', clinicalRoutes);
app.use('/api/v2', reportsRoutes);
app.use('/api/v2', adminRoutes);
app.use('/api/v2', phase5Routes);
app.use('/api/v2', syncRoutes);

// Uploaded files (lab logo, doctor signature images) — served read-only.
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

app.use(notFound);
app.use(errorHandler);

checkDb()
  .then(() => {
    app.listen(config.port, () => {
      // eslint-disable-next-line no-console
      console.log(`LIMS API listening on http://localhost:${config.port} (${config.env})`);
    });
  })
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('Cannot reach MySQL. Start MariaDB and check .env (DB_*):', err.message);
    process.exit(1);
  });
