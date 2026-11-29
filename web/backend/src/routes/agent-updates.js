// Agent update manifests served by our own backend (Phase 4).
// These are the DEFAULT manifest URLs the desktop agents check, so the
// check path works out of the box and honestly reports "up to date"
// while no newer agent release exists. No auth: versions are public.
// To ship an agent update, point the agent's *_UPDATE_URL at a manifest
// that names a newer version and a download URL (see
// offline-pc-app/shared/update-check.js).
const express = require('express');

const router = express.Router();

const WHATSAPP_VERSION = '1.0.0';
const PRINTING_VERSION = '1.0.0';

// WhatsApp agent manifest (JSON).
router.get('/whatsapp', (req, res) => {
  res.json({
    version: WHATSAPP_VERSION,
    url: null,
    size: null,
    sha256: null,
    notes: 'TayyahLab Pro WhatsApp Agent is up to date.',
  });
});

// Printing agent manifest (updates.txt style: Version / URL / Size /
// SHA256 / MD5 — the same shape as the original vendor manifest).
router.get('/printing', (req, res) => {
  res.type('text/plain').send(
    `Version=${PRINTING_VERSION}\nURL=\nSize=\nSHA256=\nMD5=\n`,
  );
});

module.exports = router;
