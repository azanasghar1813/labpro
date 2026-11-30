// Agent & Mobile App download/update manifests served by our own backend.
// No auth required so Dashboard download checks and desktop auto-updaters
// work cleanly. Configure URLs and versions via Render environment variables
// (e.g. Cloudflare R2 public URLs) without rebuilding the frontend.
const express = require('express');
const QRCode = require('qrcode');

const router = express.Router();

function getDownloadsConfig() {
  return {
    offlineAgent: {
      name: 'LabPro Offline & Print Agent',
      version: process.env.OFFLINE_AGENT_VERSION || '1.0.0',
      url: (process.env.OFFLINE_AGENT_URL || '').trim() || null,
    },
    whatsappAgent: {
      name: 'LabPro WhatsApp Agent',
      version: process.env.WHATSAPP_AGENT_VERSION || '1.0.0',
      url: (process.env.WHATSAPP_AGENT_URL || '').trim() || null,
    },
    mobileApp: {
      name: 'LabPro Mobile (Android APK)',
      version: process.env.MOBILE_APP_VERSION || '1.0.0',
      url: (process.env.MOBILE_APK_URL || '').trim() || null,
    },
  };
}

// Unified downloads manifest for Dashboard buttons + Mobile QR modal.
router.get('/downloads', async (req, res, next) => {
  try {
    const cfg = getDownloadsConfig();
    let mobileQrDataUrl = null;
    if (cfg.mobileApp.url) {
      mobileQrDataUrl = await QRCode.toDataURL(cfg.mobileApp.url, { margin: 1, width: 220 });
    }
    res.json({
      offlineAgent: cfg.offlineAgent,
      whatsappAgent: cfg.whatsappAgent,
      mobileApp: { ...cfg.mobileApp, qrDataUrl: mobileQrDataUrl },
    });
  } catch (err) {
    next(err);
  }
});

// WhatsApp agent manifest (JSON).
router.get('/whatsapp', (req, res) => {
  const { whatsappAgent } = getDownloadsConfig();
  res.json({
    version: whatsappAgent.version,
    url: whatsappAgent.url,
    size: null,
    sha256: null,
    notes: 'LabPro WhatsApp Agent',
  });
});

// Printing / Offline agent manifest (updates.txt style).
router.get('/printing', (req, res) => {
  const { offlineAgent } = getDownloadsConfig();
  res.type('text/plain').send(
    `Version=${offlineAgent.version}\nURL=${offlineAgent.url || ''}\nSize=\nSHA256=\nMD5=\n`,
  );
});

module.exports = router;
