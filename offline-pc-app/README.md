# offline-pc-app — TayyahLab Pro desktop apps (Phase 4)

Two SEPARATE Electron desktop apps for the lab PC, plus offline mode.
Original implementation throughout; the spec is the observed behaviour
(PDF §4 / Appendix C, printing-agent-analysis.md, rea-findings.md).
No vendor code, assets, or branding are copied.

```
offline-pc-app/
├── whatsapp-agent/     Electron app #1 — WhatsApp agent, 127.0.0.1:3001
│                       (GET /status, /health, /version; POST /send,
│                       /render; mywhatsapp:// deep links). Sending uses
│                       Meta's OFFICIAL WhatsApp Business API by default;
│                       the unofficial whatsapp-web.js provider is
│                       optional and disabled by default.
├── printing-agent/     Electron app #2 — Printing agent, localhost:59160
│                       (FIXED port). Slip (laser/thermal A4 + 80 mm) +
│                       barcode/QR printing, manifest self-update.
│                       SEPARATE app — never merged into the WhatsApp agent.
├── offline/            Offline mode: local MariaDB + backend + frontend
│                       on the lab PC, plus the outbox-pattern sync engine
│                       (sync.js) that pushes local work to the cloud and
│                       pulls reference data down when internet returns.
├── shared/             Small shared helpers (update-check).
└── README.md           (this file)
```

## Run each part

```bash
# WhatsApp agent (window + tray + :3001)
cd whatsapp-agent && npm install && cp .env.example .env && npm start

# Printing agent (tray app + :59160)
cd printing-agent && npm install && cp .env.example .env && npm start

# Offline mode (local DB + API :4001 + frontend :4174)
cd offline && ./setup-local-db.sh && ./start-offline.sh
# ... when internet returns:
CLOUD_API_URL=http://<cloud-host>:4000 SYNC_USER="demo demo" SYNC_PASSWORD=... ./sync-now.sh
```

Headless smoke tests (HTTP contract only, no PDF rendering):
`npm run server` in either agent folder.

## The ONE known blocker

**Meta WhatsApp Business credentials** (phone number ID + API token)
do not exist for this project yet and were never invented. Until Azan
provides them, the WhatsApp agent runs with sending DISABLED and reports
honestly (`/status` → `connected:false`, reason
'WhatsApp Business credentials not configured'; `POST /send` → 503;
Send PDF / Send Link stay disabled in the web app). Everything else in
this phase is built and verified.

## Pinned contracts

- WhatsApp: see `whatsapp-agent/README.md` (Appendix C, exact).
- Printing: see `printing-agent/README.md` — the vendor's print-job
  endpoint was never documented, so this rebuild pins it
  (`POST /print {type, pdfBase64|html|text, format, copies, caseId,
  labCopy}`) and the web backend matches it exactly.
- Sync: see `offline/README.md` + `web/backend/src/routes/sync.js`
  (outbox pattern, server-wins conflicts, reference data syncs down).
