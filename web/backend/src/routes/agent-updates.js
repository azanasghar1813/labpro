// Agent & Mobile App download/update manifests served by our own backend.
// Supports a remote Cloudflare R2 manifest.json (DOWNLOADS_MANIFEST_URL)
// so new versions can be shipped by uploading to R2 alone — zero Render
// or Vercel edits needed. Falls back to env vars if unset or unreachable.
const express = require('express');
const QRCode = require('qrcode');

const router = express.Router();

function getEnvDownloadsConfig() {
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

async function resolveDownloadsConfig() {
  const base = getEnvDownloadsConfig();
  const manifestUrl = (process.env.DOWNLOADS_MANIFEST_URL || '').trim();
  if (!manifestUrl) return base;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(manifestUrl, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return base;
    const remote = await res.json();
    const merge = (key) => ({
      name: remote?.[key]?.name || base[key].name,
      version: remote?.[key]?.version || base[key].version,
      url: remote?.[key]?.url || base[key].url,
    });
    return {
      offlineAgent: merge('offlineAgent'),
      whatsappAgent: merge('whatsappAgent'),
      mobileApp: merge('mobileApp'),
    };
  } catch {
    return base;
  } finally {
    clearTimeout(timer);
  }
}

// Unified downloads manifest for Dashboard buttons + Mobile QR modal.
router.get('/downloads', async (req, res, next) => {
  try {
    const cfg = await resolveDownloadsConfig();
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
router.get('/whatsapp', async (req, res, next) => {
  try {
    const { whatsappAgent } = await resolveDownloadsConfig();
    res.json({
      version: whatsappAgent.version,
      url: whatsappAgent.url,
      size: null,
      sha256: null,
      notes: 'LabPro WhatsApp Agent',
    });
  } catch (err) {
    next(err);
  }
});

// Printing / Offline agent manifest (updates.txt style).
router.get('/printing', async (req, res, next) => {
  try {
    const { offlineAgent } = await resolveDownloadsConfig();
    res.type('text/plain').send(
      `Version=${offlineAgent.version}\nURL=${offlineAgent.url || ''}\nSize=\nSHA256=\nMD5=\n`,
    );
  } catch (err) {
    next(err);
  }
});

module.exports = router;
