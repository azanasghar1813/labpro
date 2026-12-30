// TayyahLab Pro WhatsApp Agent — local HTTP server.
//
// EXACT contract from the spec (PDF Appendix C), reproduced precisely:
//   GET  /status   agent status (dashboard Agents row)
//   GET  /health   health check
//   GET  /version  agent version
//   POST /send     {phone, message, mediaPath} -> {success, messageId}
//                  400 {success:false, error:'Send failed'}
//                  503 {success:false, error:'WhatsApp Business credentials
//                      not configured'} when no Meta credentials are set
//                  500 on exception
//   POST /render   {html, isSlip} (+ optional ?name=) -> renders HTML to PDF
//                  via Chromium printToPDF (honours @page size, A4/Letter),
//                  saves to Desktop/"PDF Reports" (or Desktop/"PDF Bills"
//                  when isSlip=true) -> {success, savedPath, mediaPath}
//                  400 if html is missing/empty; 500 on render failure
//   any other path -> 404 {success:false, error:'Not found: METHOD /path'}
//   Max file 10 MB. Binds 127.0.0.1 only. CORS allowlist: our own app
//   origins (never vendor domains).
//
// Transport is swappable behind /send (see providers/): the default is
// Meta's official WhatsApp Business API; the optional whatsapp-web.js
// provider is disabled by default. Nothing here ever invents a success:
// a send that did not happen is reported as a failure.
const cors = require('cors');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./config');

function desktopDir(customDesktop) {
  return customDesktop || path.join(os.homedir(), 'Desktop');
}

function toBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

// Pick a PDF page size from an @page rule in the HTML, else A4.
function pageSizeFromHtml(html) {
  const m = String(html).match(/@page\s*{[^}]*size\s*:\s*(A4|Letter|Legal|A3|A5|80mm(?:\s+\d+mm)?)/i);
  return m ? (/^80mm/i.test(m[1]) ? 'thermal' : m[1]) : 'A4';
}

function createServer({ provider, renderPdf, desktopPath, onEvent }) {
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

  // Agent state shared with the Electron window (and the tray tooltip).
  function agentState() {
    const p = provider.status();
    const connected = provider.ready();
    const qrDataUrl = provider.getQr ? provider.getQr() : null;
    return {
      status: connected ? 'online' : (p.state === 'not-configured' ? 'not-configured' : p.state),
      connected,
      configured: provider.ready(),
      provider: provider.name,
      providerLabel: provider.label,
      sessionState: p.state,
      version: config.version,
      reason: connected ? null : p.reason,
      qrAvailable: Boolean(qrDataUrl),
      qrDataUrl,
    };
  }

  app.get('/status', (req, res) => {
    const { qrDataUrl, ...status } = agentState();
    res.json(status);
  });

  app.get('/health', (req, res) => res.json({ status: 'ok', version: config.version }));

  app.get('/version', (req, res) => res.json({ version: config.version }));

  // QR code for the optional whatsapp-web provider only. The default
  // Business provider has no QR login (it connects via Meta credentials).
  app.get('/qr', (req, res) => {
    if (req.get('Origin')) return res.sendStatus(403);
    res.set('Cache-Control','no-store');
    const qr = provider.getQr ? provider.getQr() : null;
    if (!qr) return res.status(404).json({ success: false, error: 'No QR code available for this provider.' });
    res.json({ success: true, qrDataUrl: qr });
  });

  app.post('/send', async (req, res) => {
    const { phone, message, mediaPath } = req.body || {};
    if (provider.name === 'whatsapp-business' && !provider.ready()) {
      return res.status(503).json({ success: false, error: 'WhatsApp Business credentials not configured' });
    }
    if (!provider.ready()) {
      return res.status(503).json({ success: false, error: provider.status().reason || 'WhatsApp is not connected' });
    }
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15 || (!message && !mediaPath)) {
      return res.status(400).json({ success: false, error: 'Send failed' });
    }
    if (mediaPath) {
      try {
        const target = fs.realpathSync(mediaPath);
        const allowed = ['PDF Bills', 'PDF Reports'].some(folder =>
          path.dirname(target) === path.resolve(desktopDir(desktopPath),folder));
        if (!allowed || path.extname(target).toLowerCase() !== '.pdf') return res.status(400).json({success:false,error:'Use an agent-rendered PDF.'});
        const stat = fs.statSync(target);
        if (!stat.isFile() || stat.size > config.maxFileBytes) {
          return res.status(400).json({ success: false, error: 'Send failed' });
        }
      } catch {
        return res.status(400).json({ success: false, error: 'Send failed' });
      }
    }
    try {
      const out = await provider.send({ phone, message, mediaPath });
      if (onEvent) onEvent({ type: 'sent', phone, messageId: out.messageId });
      return res.json({ success: true, messageId: out.messageId });
    } catch (err) {
      // A failed send is a 400 with the contract's error text — never a
      // fake messageId. Genuine exceptions (network, API outage) are 500.
      const msg = String((err && err.message) || '');
      if (/not configured|not signed in/i.test(msg)) {
        return res.status(503).json({ success: false, error: msg });
      }
      if (/WhatsApp Business (API error|media upload failed)/i.test(msg)) {
        return res.status(500).json({ success: false, error: msg });
      }
      return res.status(400).json({ success: false, error: 'Send failed' });
    }
  });

  app.post('/render', async (req, res) => {
    const { html, isSlip } = req.body || {};
    if (!html || !String(html).trim()) {
      return res.status(400).json({ success: false, error: 'html is required' });
    }
    if (!renderPdf) {
      return res.status(500).json({ success: false, error: 'PDF rendering requires the Electron app (Chromium). Start the agent with: npm start' });
    }
    try {
      const slipFlag = toBool(isSlip !== undefined ? isSlip : req.query.isSlip);
      const pdf = await renderPdf(html, pageSizeFromHtml(html));
      const folder = path.join(desktopDir(desktopPath), slipFlag ? 'PDF Bills' : 'PDF Reports');
      fs.mkdirSync(folder, { recursive: true });
      const base = String(req.query.name || '').replace(/[^A-Za-z0-9._-]+/g, '_') || `document-${Date.now()}`;
      const fileName = base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
      const savedPath = path.join(folder, fileName);
      fs.writeFileSync(savedPath, pdf, {flag:'wx'});
      if (onEvent) onEvent({ type: 'rendered', savedPath });
      return res.json({ success: true, savedPath, mediaPath: savedPath });
    } catch (err) {
      return res.status(500).json({ success: false, error: `Render failed: ${err.message}` });
    }
  });

  app.post('/restart', async (req, res) => {
    if (typeof provider.restart !== 'function') {
      return res.json({ success: true, message: 'Provider does not require restart.' });
    }
    try {
      await provider.restart(() => {});
      return res.json({ success: true, state: agentState() });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Unknown paths: the contract's exact 404 shape.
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
    agentState,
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

// Standalone mode: `node src/server.js` — runs the HTTP server without
// the Electron window (PDF rendering unavailable; everything else works).
// The real desktop app is `npm start` (Electron, with Chromium rendering).
if (require.main === module) {
  const { createProvider } = require('./providers');
  const sharedDataDir = process.env.WA_DATA_DIR || path.join(__dirname, '..', 'data');
  const provider = createProvider(config, sharedDataDir);
  const srv = createServer({ provider, renderPdf: null });
  srv.start()
    .then(async () => {
      // eslint-disable-next-line no-console
      console.log(`WhatsApp agent listening on http://${config.host}:${config.port} (standalone, no PDF rendering)`);
      if (provider.start) {
        provider.start(() => {}).catch((err) => {
          // eslint-disable-next-line no-console
          console.error(`Provider start failed: ${err.message}`);
        });
      }
      // eslint-disable-next-line no-console
      console.log(`Provider: ${provider.label} — configured: ${provider.ready()}`);
    })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { createServer, desktopDir, pageSizeFromHtml };
