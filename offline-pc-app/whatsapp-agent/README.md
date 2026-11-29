# TayyahLab Pro WhatsApp Agent

Electron tray app that exposes the local WhatsApp contract on
`http://127.0.0.1:3001` (loopback only). Original implementation — the
spec is the observed contract (PDF Appendix C); no vendor code or assets.

## Contract (exact)

| Endpoint | Request | Response |
|---|---|---|
| `GET /status` | — | Agent status: `{status, connected, configured, provider, providerLabel, sessionState, version, reason, qrAvailable}` |
| `GET /health` | — | `{status:'ok', version}` |
| `GET /version` | — | `{version}` |
| `POST /send` | `{phone, message, mediaPath}` | `{success, messageId}` on success; `400 {success:false, error:'Send failed'}`; `503 {success:false, error:'WhatsApp Business credentials not configured'}` when no Meta credentials are set; `500` on exception |
| `POST /render` | `{html, isSlip}` (+ optional `?name=`) | Renders HTML to PDF via Chromium `printToPDF` (honours `@page` size, A4/Letter), saves to Desktop/`PDF Reports` (or Desktop/`PDF Bills` when `isSlip=true`) → `{success, savedPath, mediaPath}`; `400` if html is missing/empty; `500` on render failure |
| any other path | — | `404 {success:false, error:'Not found: METHOD /path'}` |

Max request size 10 MB. CORS allowlist: our own app origins
(`http://localhost:4173`, `http://localhost:5173`, plus `WEB_ORIGIN`).
Deep link: `mywhatsapp:///send?phone=…&message=…&mediaPath=…` (only
`/send`).

## Transport — two providers, one /send contract

- **`whatsapp-business` (DEFAULT)** — Meta's official WhatsApp Business
  API (`POST https://graph.facebook.com/v20.0/<phone-number-id>/messages`,
  Bearer token). Text, media (uploaded to `/media` first, then sent by
  media id) and approved templates. The Welcome and Report Ready messages
  map onto approved Meta templates keeping the same `{placeholders}`:
  set `WHATSAPP_WELCOME_TEMPLATE` / `WHATSAPP_REPORT_READY_TEMPLATE` to
  the approved template names and the agent sends those messages as
  templates; otherwise it sends plain text. **No QR login for this
  provider** — it connects via Meta credentials.
- **`whatsapp-web` (OPTIONAL, disabled by default)** — the unofficial
  `whatsapp-web.js` automation with QR-code login (LocalAuth session in
  the app data folder). Only as a swappable provider, never the default,
  clearly labelled unofficial in the UI and docs. `whatsapp-web.js` is an
  optional dependency: install it only if this provider is ever chosen
  (`npm install whatsapp-web.js`).

## Credentials — the ONE known blocker

No Meta credentials exist for this project yet. Until
`WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_API_TOKEN` are set in `.env`,
the agent runs with sending **disabled** and reports honestly:

- `GET /status` → `connected:false`, `reason:'WhatsApp Business credentials not configured'`
- `POST /send` → `503 {success:false, error:'WhatsApp Business credentials not configured'}`
- The agent window shows "Not configured — add Meta credentials", the
  Send test button is disabled, and the web app keeps showing its honest
  not-installed / not-configured state.

Never invent these credentials. Get them from Meta Business Suite >
WhatsApp > API Setup and put them in `.env` (see `.env.example`).

## Auto-update

On launch (and via "Check for update" in the window) the agent checks
`WHATSAPP_UPDATE_URL` (default: our own backend's
`/api/v2/agent-updates/whatsapp`, which serves a manifest for the current
version). A newer version is downloaded to the app-data `updates/`
folder with SHA256 verification and reported in the UI; nothing is
installed silently.

## Run

```bash
npm install
cp .env.example .env   # add Meta credentials when available
npm start              # Electron app (window + tray + server on :3001)
# Headless smoke test of the HTTP contract (no PDF rendering):
npm run server         # node src/server.js
```

`/render` needs the Electron app (Chromium `printToPDF`); the standalone
server returns a clear 500 for it.
