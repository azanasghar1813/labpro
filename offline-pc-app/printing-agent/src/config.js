// Configuration for the Printing Agent. The port is FIXED at 59160
// (verified: the original agent keeps this port across many restarts;
// the web app probes http://localhost:59160/status).
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

module.exports = {
  version: '1.0.0',
  host: process.env.HOST || '127.0.0.1',
  port: parseInt(process.env.PORT || '59160', 10),
  printerName: (process.env.PRINTER_NAME || '').trim() || null,
  jobsDir: (process.env.JOBS_DIR || '').trim() || null,
  updateUrl: (process.env.PRINT_UPDATE_URL || 'http://localhost:4000/api/v2/agent-updates/printing').trim(),
  maxFileBytes: 10 * 1024 * 1024, // 10 MB
};
