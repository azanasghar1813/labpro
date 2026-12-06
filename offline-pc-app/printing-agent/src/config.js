// Configuration for the Printing Agent.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pkg = require('../package.json');

const parsedPort = parseInt(process.env.PRINT_PORT || process.env.PORT || '59160', 10);

module.exports = {
  version: pkg.version || '1.0.0',
  host: process.env.HOST || '127.0.0.1',
  port: Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 59160,
  printerName: (process.env.PRINTER_NAME || '').trim() || null,
  jobsDir: (process.env.JOBS_DIR || '').trim() || null,
  updateUrl: (process.env.PRINT_UPDATE_URL || 'http://localhost:4000/api/v2/agent-updates/printing').trim(),
  maxFileBytes: 10 * 1024 * 1024, // 10 MB
  corsOrigins: [
    'http://localhost:4173',
    'http://localhost:5173',
    'http://localhost:4200',
    'https://lims.pathcaresoft.com',
    'https://web.pathcaresoft.com',
    'https://lims.3bytelabs.com',
    'null',
    ...(process.env.WEB_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean),
    ...(process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  ],
};
