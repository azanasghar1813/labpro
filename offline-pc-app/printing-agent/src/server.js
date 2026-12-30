// TayyahLab Pro Printing Agent — local HTTP server.
//
// PINNED CONTRACT (defined by this rebuild — the vendor's print-job
// endpoint was never documented, PDF §4.3 — and the web backend matches
// it exactly):
//   GET  /status    {status:'running', connected:true, version, printers,
//                    defaultPrinter, jobsDir, readyToPrint}
//   GET  /health    {status:'ok', version}
//   GET  /version   {version}
//   GET  /printers  [{name, isDefault, status}] — system printers; [] when
//                    the OS has none (this VM has no printer)
//   POST /print     {type:'slip'|'report'|'barcode', html?, pdfBase64?,
//                    text?, copies?, printer?, format?:'a4'|'thermal',
//                    caseId?, labCopy?}
//                    -> {success, jobId, status, outputPath, printer}
//                    status is 'printed' (sent to a system printer) or
//                    'saved-to-file' (no system printer: the rendered PDF
//                    is the job output). A job is only reported successful
//                    when its output file exists. 400 on bad input,
//                    500/502 when rendering or the spooler fails.
//   GET  /jobs      recent print jobs with status (latest 50)
//   GET  /jobs/:id  one job
//   any other path -> 404 {success:false, error:'Not found: METHOD /path'}
//   Max request size 10 MB. Binds 127.0.0.1:59160 (FIXED port).
//
// Lab Setting flags (from the web app, passed in the print request):
//   thermalSlip -> format 'thermal' (80 mm receipt); otherwise 'a4'.
//   printLabCopy (per case) -> labCopy:true; the slip PDF the backend
//   sends already contains the Lab Copy page when the lab's slip template
//   is 1, and the flag is recorded on the job.
const cors = require('cors');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./config');
const { listPrinters, printFile } = require('./printers');
const { JobStore, newJobId } = require('./jobs');
const { barcodePdf } = require('./barcode');

function createServer({ renderPdf, dataDir, onEvent } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (origin && !config.corsOrigins.includes(origin)) return res.status(403).json({ error: 'Origin not allowed' });
    next();
  });
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: false, limit: '10mb' }));

  const resolvedDataDir = dataDir || path.join(__dirname, '..', 'data');
  const jobsDir = config.jobsDir || path.join(resolvedDataDir, 'jobs');
  const store = new JobStore(jobsDir);

  async function statusPayload() {
    const printers = await listPrinters();
    const def = printers.find((p) => p.isDefault) || null;
    return {
      status: 'running',
      connected: true,
      version: config.version,
      printers,
      defaultPrinter: config.printerName || (def ? def.name : null),
      jobsDir,
      readyToPrint: true,
    };
  }

  app.get('/status', async (req, res) => res.json(await statusPayload()));
  app.get('/health', (req, res) => res.json({ status: 'ok', version: config.version }));
  app.get('/version', (req, res) => res.json({ version: config.version }));
  app.get('/printers', async (req, res) => res.json({ printers: await listPrinters() }));
  app.get('/jobs', (req, res) => res.json({ jobs: store.list(50) }));
  app.get('/jobs/:id', (req, res) => {
    const job = store.get(req.params.id);
    if (!job) return res.status(404).json({ success: false, error: 'Job not found.' });
    res.json({ job });
  });

  app.post('/print', async (req, res) => {
    const b = req.body || {};
    // Accept the backend's shape and the legacy {kind} alias.
    const type = b.type || (b.kind === 'report' ? 'report' : b.kind === 'slip' ? 'slip' : null);
    const format = b.format === 'thermal' ? 'thermal' : 'a4';
    const copies = Math.max(1, Math.min(10, parseInt(b.copies || '1', 10) || 1));
    if (!['slip', 'report', 'barcode'].includes(type)) {
      return res.status(400).json({ success: false, error: "type must be 'slip', 'report' or 'barcode'." });
    }
    const jobId = newJobId();
    const outputPath = path.join(jobsDir, `${jobId}.pdf`);
    store.add({
      id: jobId, type, format, copies, caseId: b.caseId || null,
      labCopy: Boolean(b.labCopy), printer: b.printer || config.printerName || null,
      status: 'rendering', outputPath: null, createdAt: new Date().toISOString(),
    });
    try {
      let pdf;
      if (type === 'barcode') {
        if (!b.text || !String(b.text).trim()) {
          store.update(jobId, { status: 'failed', error: 'text is required for a barcode job.' });
          return res.status(400).json({ success: false, error: 'text is required for a barcode job.', jobId });
        }
        pdf = await barcodePdf({ text: String(b.text), kind: b.barcodeType === 'qrcode' ? 'qrcode' : 'code128', format });
      } else if (b.pdfBase64) {
        pdf = Buffer.from(String(b.pdfBase64), 'base64');
        if (pdf.length === 0 || pdf.length > config.maxFileBytes) {
          store.update(jobId, { status: 'failed', error: 'pdfBase64 is empty or larger than 10 MB.' });
          return res.status(400).json({ success: false, error: 'pdfBase64 is empty or larger than 10 MB.', jobId });
        }
        if (pdf.slice(0, 4).toString() !== '%PDF' || !pdf.slice(-1024).toString().includes('%%EOF')) {
          store.update(jobId, { status: 'failed', error: 'pdfBase64 is not a valid complete PDF.' });
          return res.status(400).json({ success: false, error: 'pdfBase64 is not a valid complete PDF.', jobId });
        }
      } else if (b.html) {
        if (!renderPdf) {
          store.update(jobId, { status: 'failed', error: 'HTML printing requires the Electron app (Chromium).' });
          return res.status(500).json({ success: false, error: 'HTML printing requires the Electron app (Chromium). Start the agent with: npm start', jobId });
        }
        // Thermal: 80 mm wide receipt page — rendered via CSS @page
        // (see main.js renderPdf; Electron rejects micron page sizes).
        const pageSize = format === 'thermal' ? 'thermal' : 'A4';
        pdf = await renderPdf(String(b.html), pageSize);
      } else {
        store.update(jobId, { status: 'failed', error: 'Nothing to print: give pdfBase64, html, or (for barcode) text.' });
        return res.status(400).json({ success: false, error: 'Nothing to print: give pdfBase64, html, or (for barcode) text.', jobId });
      }
      if (!pdf || pdf.length === 0 || pdf.slice(0, 4).toString() !== '%PDF') {
        store.update(jobId, { status: 'failed', error: 'Rendered PDF is empty or invalid.' });
        return res.status(500).json({ success: false, error: 'Rendered PDF is empty or invalid.', jobId });
      }
      fs.writeFileSync(outputPath, pdf);
      store.update(jobId, { outputPath });
      if (onEvent) onEvent({ type: 'job-rendered', jobId, outputPath });

      // A system printer, when one exists, gets the job via the spooler.
      // When none exists the rendered file IS the output — recorded
      // honestly as saved-to-file, never claimed as printed.
      const printers = await listPrinters();
      const target = b.printer || config.printerName || (printers.find((p) => p.isDefault) || {}).name || null;
      if (target && String(target).trim().startsWith('-')) {
        store.update(jobId, { status: 'failed', error: 'Invalid printer name.' });
        return res.status(400).json({ success: false, error: 'Invalid printer name.', jobId });
      }
      if (!target) {
        store.update(jobId, { status: 'saved-to-file', printer: null });
        return res.json({ success: true, jobId, status: 'saved-to-file', copies, outputPath, printer: null, message: 'No system printer is installed on this computer. The print job was rendered to a PDF file.' });
      }
      const printed = await printFile(outputPath, { printer: target, copies });
      if (!printed.ok) {
        store.update(jobId, { status: 'print-failed', printer: target, error: printed.error });
        return res.status(502).json({ success: false, error: `Print job rendered but the printer rejected it: ${printed.error}`, jobId, status: 'print-failed', outputPath });
      }
      store.update(jobId, { status: 'printed', printer: target });
      return res.json({ success: true, jobId, status: 'printed', copies, outputPath, printer: target });
    } catch (err) {
      store.update(jobId, { status: 'failed', error: err.message });
      return res.status(500).json({ success: false, error: `Print failed: ${err.message}`, jobId });
    }
  });

  app.use((req, res) => {
    res.status(404).json({ success: false, error: `Not found: ${req.method} ${req.path}` });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ success: false, error: 'Request is larger than 10 MB.' });
    }
    if (err && (err.type === 'entity.parse.failed' || err.status === 400)) {
      return res.status(400).json({ success: false, error: 'Invalid JSON request body.' });
    }
    return res.status(500).json({ success: false, error: err.message || 'Internal error' });
  });

  let server = null;
  return {
    app,
    jobsDir,
    statusPayload,
    listen(port, host, cb) {
      const targetPort = port !== undefined && port !== null ? port : config.port;
      const targetHost = host || config.host;
      server = app.listen(targetPort, targetHost, cb);
      return server;
    },
    start() {
      return new Promise((resolve, reject) => {
        server = app.listen(config.port, config.host, () => resolve(server));
        server.on('error', reject);
      });
    },
    stop() {
      return new Promise((resolve) => { if (server) server.close(() => resolve()); else resolve(); });
    },
  };
}

// Standalone mode: `node src/server.js` — HTTP server without the
// Electron window (HTML jobs need the Electron app; PDF/barcode jobs work).
if (require.main === module) {
  const srv = createServer({ renderPdf: null, dataDir: path.join(__dirname, '..', 'data') });
  srv.start()
    .then(() => {
      // eslint-disable-next-line no-console
      console.log(`Printing agent listening on http://${config.host}:${config.port} (standalone, no HTML rendering)`);
    })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { createServer };
