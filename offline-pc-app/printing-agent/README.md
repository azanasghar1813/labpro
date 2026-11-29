# TayyahLab Pro Printing Agent

Separate Electron tray app on `http://localhost:59160` (**fixed port** —
verified: survives many restarts). This is a SEPARATE app from the
WhatsApp agent — never merged into it. Original implementation; the
spec is the observed behaviour (PDF §4.3, printing-agent-analysis.md).

## Pinned HTTP API (defined by this rebuild — the vendor's print-job endpoint was never documented)

| Endpoint | Request | Response |
|---|---|---|
| `GET /status` | — | `{status:'running', connected:true, version, printers, defaultPrinter, jobsDir, readyToPrint}` |
| `GET /health` | — | `{status:'ok', version}` |
| `GET /version` | — | `{version}` |
| `GET /printers` | — | `{printers:[{name, isDefault, status}]}` — system printers; `[]` when the OS has none |
| `POST /print` | `{type:'slip'\|'report'\|'barcode', html?, pdfBase64?, text?, copies?, printer?, format?:'a4'\|'thermal', caseId?, labCopy?}` | `{success, jobId, status, outputPath, printer}` — `status` is `'printed'` (sent to a system printer) or `'saved-to-file'` (no system printer: the rendered PDF is the job output). `400` on bad input, `500`/`502` when rendering or the spooler fails |
| `GET /jobs` | — | Recent print jobs with status (latest 50) |
| `GET /jobs/:id` | — | One job |
| any other path | — | `404 {success:false, error:'Not found: METHOD /path'}` |

Max request size 10 MB.

## Printing

- **Slip / report:** the web backend sends the server-generated slip or
  report PDF as `pdfBase64` (A4), or HTML (rendered here via Chromium
  `printToPDF`). `format:'thermal'` renders an 80 mm receipt page.
- **Barcode / QR:** `{type:'barcode', text, barcodeType:'code128'|'qrcode'}`
  renders a label PDF with bwip-js / qrcode.
- **No physical printer?** The job is still rendered to
  `<app-data>/jobs/<jobId>.pdf` and recorded with status
  `'saved-to-file'` — the response says so honestly. A job is only ever
  reported successful when its output file exists. When a CUPS/system
  printer exists, the file is sent to it (`lp`, system default unless
  `printer` names one) and the status is `'printed'`.
- **Lab Setting flags:** `thermalSlip` (lab setting) → `format:'thermal'`;
  `printLabCopy` (per case) → `labCopy:true` on the job (the slip PDF the
  backend sends already contains the Lab Copy page when the lab's slip
  template is 1).

## Self-update (manifest)

On launch (and via the "Check update?" link in the window) the agent
checks `PRINT_UPDATE_URL` (default: our own backend's
`/api/v2/agent-updates/printing`, which serves an `updates.txt`-style
manifest — `Version` / `URL` / `Size` / `SHA256` / `MD5` — for the current
version). When current it reports **"Your software is up to date"**; a
newer version is downloaded to the app-data `updates/` folder with hash
verification and reported in the UI.

## Run

```bash
npm install
cp .env.example .env   # optional: PRINTER_NAME
npm start              # Electron tray app (window + server on :59160)
# Headless smoke test (no HTML rendering):
npm run server         # node src/server.js
```
