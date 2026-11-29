# TayyahLab Pro — Rebuild (original implementation)

A laboratory information management system rebuilt from observed behaviour
of the PathCareSoft demo (see `../PathCareSoft-Detailed-Analysis.pdf`).
Software name: **TayyahLab Pro**; lab: **Tayyah Medical Store** (rebranded
in Phase 3 from the seed lab's old name).
No vendor code, assets, or branding are copied: the spec is the observed
screens, routes, API shape, and data model only.

## Project layout

```
lims/
├── web/
│   ├── frontend/        React + Vite + TypeScript (the web app)
│   └── backend/         Node.js + Express + MySQL (the API)
├── offline-pc-app/      Electron desktop app: WhatsApp agent + Printing
│                        agent + offline mode — built in Phase 4
├── mobile-app/          Flutter + Dart mobile app (same backend API:
│                        login, dashboard, search, booking, results) —
│                        built after the API is stable
└── README.md            (this file)
```

## Quick start — how to run each part

Requirements: Node.js ≥ 20, MariaDB/MySQL, (for mobile) Flutter 3.35+.

```bash
# 1. Database — create the DB + user, then migrate + seed:
mysql -u root -e "CREATE DATABASE lims; CREATE USER 'lims_app'@'localhost' IDENTIFIED BY '<redacted>'; GRANT ALL ON lims.* TO 'lims_app'@'localhost';"
cd web/backend && npm install && cp .env.example .env   # edit DB_PASSWORD + JWT_SECRET
npm run migrate && npm run seed

# 2. API (port 4000)
npm start

# 3. Frontend (port 4173) — in a second terminal:
cd web/frontend && npm install && npm run build && npm run preview
# (or `npm run dev` for hot reload on :5173)
```

Open http://localhost:4173 — demo-only logins: `demo demo` / `demo123`
(Admin, all 25 permissions), `demo1122` / `demo123` (Reception),
`4055934` / `patient123` (Patient online-report login).

**Desktop agents** (lab PC):
```bash
cd offline-pc-app/whatsapp-agent && npm install && cp .env.example .env && npm start  # 127.0.0.1:3001
cd offline-pc-app/printing-agent && npm install && cp .env.example .env && npm start  # localhost:59160
```
WhatsApp defaults to the official Business API — set its phone number ID +
API token in the agent `.env` (never invented; sending stays disabled
until then). Printing renders to files (`saved-to-file`) when no printer
is attached.

**Offline mode:** `cd offline-pc-app/offline && ./setup-local-db.sh &&
./start-offline.sh` (local API :4001 + frontend :4174), then
`./sync-now.sh` when internet returns. Server wins on conflict.

**Mobile app:** `cd mobile-app && flutter pub get && flutter run`
(API base URL via `--dart-define=API_BASE_URL=http://<server>:4000`;
Android emulator: `http://10.0.2.2:4000`).

Full runbooks: `docs/DEPLOYMENT.md`, `docs/BACKUP.md`. Verification
record: `docs/PHASE6-CHECKLIST.md` (§1–§13).

## Phase 3 — what exists now

- **Operators** (`/operators`, §3.16, permission "Operator"): table Lab / Role /
  Name / Allow Login toggle / Edit/Delete; Add Operator modal with Operator
  Name, Password, Designation, Contact, Role, Status and the 25-permission
  matrix. Passwords are bcrypt-hashed and never returned by any API.
  New operators can log in immediately with exactly the permissions granted
  (sidebar hides the rest; direct navigation to a forbidden screen →
  `/forbidden`).
- **Collection Points** (`/collection-points`, §3.13, "Collection Point"):
  Add/Search/table, Add/Edit modal (Name, Contact, Address, Active).
- **Panels** (`/panels`, §3.18, "Panel"): Assign Panel + Add Panel; table
  with Cash Panel / Active; Assign Panel makes a panel the lab's default
  for new bookings (booking pre-selects it).
- **Panel Authorization** (`/panel-authorization`, §3.20, "Panel"): Select
  Panel combobox; Authorize All, Copy Rate List, Delete Rate List (Copy/
  Delete disabled until a panel is chosen and a rate list exists); search
  by test name; per-row editable price + Authorize button (disabled until
  a panel is chosen); Columns dropdown; pagination 50/page (10/25/50/100).
- **Test Prices** (`/test-prices`, §3.19, "Test Setting"): Search Test,
  Panel dropdown (panel price overrides catalog price), Export downloads a
  real CSV; inline price editing with Update enabled only after a change;
  toast "Test price updated successfully."; pagination 50/page.
  Seed catalog is ~127 generic standard tests (see Seed data) so pagination
  and search are genuinely testable.
- **Test Setting** (`/test-setting`, §3.25, "Test Setting"): Search,
  Department/Status filters, Add Test, "Show parameters for Collection
  tests" toggle; table with ACTIVE toggle; Add/Edit modal with ALL §3.25
  fields (Department*, Report Heading, Short Code, Due, Test Name*,
  Pattern, Charges*, Specimen, Container, Active/Special/Semi Special/
  Out Source, Result Template 1/2, Test Options, Male/Female reference
  ranges with Min/Max, Min/Max Critical, Units, Printable, and a real
  rich-text Test Description editor saving HTML). Collection tests also
  manage sub-tests/parameters (add/remove/reorder by display number).
- **Test Packages** (`/test-packages`, §3.21, "Test Setting"): Add Package
  with a REAL test picker — multi-select tests with a per-test price and
  a computed package total (the original had no picker; this is the fix).
  Packages appear in the booking test search and add all their tests.
- **Test Sequence** (`/test-sequence`, §3.22, "Test Setting"): Select
  Collection Test; editable display numbers; duplicates are rejected
  with a clear message (DB UNIQUE(test_id, display_number) + API check —
  the original's duplicate 13/15 defect is impossible).
- **Formulas** (`/formulas`, §3.23, "Test Setting"): Collection Test
  combobox, parameter chips inserting {taid} tokens, Age {age} / Sex
  {sex} chips, eGFR (CKD-EPI) preset, Result parameter, Round decimals,
  Formula textbox, operator buttons, "Invoke when this parameter is
  entered", Add Formula, defined-formulas list. Formulas REALLY evaluate:
  when the invoke parameter is entered in Results, the derived value is
  computed server-side with mathjs (never raw eval()) and stored with
  the results. A Test Evaluate button dry-runs a formula.
- **Out Source Labs** (`/outsource-labs`, §3.24, "Test Setting"): Add
  Out Source Lab (Lab Name only), table, Edit/Delete, empty state.
- **Signature** (`/signature`, §3.14, "Signature"): 8 doctor cards —
  Name, Qualifications, Role, Signature Image (real upload, PNG/JPG
  max 2 MB, stored under `backend/uploads/signatures/` and served at
  `/uploads/...`), Active toggle, Position In Report (Left/Center/
  Right), Save Signature per card. Saved signatures (image + name +
  qualifications, in position order) appear on the report preview/PDF.
- **Lab Setting** (`/lab-setting`, §3.15, "Lab Setting"): all three tabs
  save and persist — Lab tab (Lab Name, Slogan, Email, Phone, Website,
  Address, Timing, Print Footer, Logo Upload (PNG/JPG max 2 MB, shown
  in the dashboard banner and slip/report headers), all toggles incl.
  Skip Verification / Allow Print With Balance, Same Day Report Hours,
  Operator Discount Limit, Welcome + Report Ready message templates with
  {patient_name} {age_gender} {total_bill} {discount} {net_bill} {paid}
  {balance} {report_link} placeholders); Slip tab (Default Slip Template
  1 = Lab Copy + Patient Copy, 2 = Patient Copy only, Show Template);
  Report tab (Default Report Template, Show Template, Show Header /
  Footer / Signature / Contact Info toggles, margins, Header/Footer
  height, Font + size, Print With Balance, Show Barcode). The report
  preview/PDF and slip respect these settings (header/footer/signature
  visibility, margins, slip template).
- **Password** (`/password`, §3.27, "Password"): Change Password with
  Current/New/Confirm; Update disabled until all fields are filled;
  wrong current password is a real error; on success the user is signed
  out (all tabs) and must sign in with the new password.
- **Sidebar permission mapping (Phase 3):** Operators → Operator;
  Collection Points → Collection Point; Panels + Panel Authorization →
  Panel; Test Prices, Test Setting, Test Packages, Test Sequence,
  Formulas, Out Source Labs → Test Setting; Signature → Signature;
  Lab Setting → Lab Setting; Password → Password.
- **API** (`/api/v2`, JWT + requirePermission): operators CRUD + allow-
  login toggle; collection-points CRUD; panels CRUD + assign; panel-
  authorization (list, authorize, authorize-all, copy-rate-list,
  delete-rate-list); test-prices (paginated/searchable/panel-aware,
  update, CSV export); test-setting CRUD + active toggle + sub-test
  CRUD; test-packages CRUD; test-sequence GET/PUT (validated unique);
  formulas CRUD + evaluate; outsource-labs CRUD; signatures CRUD +
  image upload; lab-settings/full GET/PUT + logo upload;
  change-password. Every endpoint validates input and returns proper
  JSON errors.

## Phase 1 — what exists now

- **New Patient booking** (`/reception/patient-booking`, §3.2): Search by Phone /
  Name (returning-patient lookup), Collection Point, Panel, Consultant, Patient
  Name, Phone, WhatsApp No., Age + Age Unit (Y/M/D), Gender, Due Date & Time
  (defaults to +2 hours), Date & Time (auto), live "Advance Search For Test",
  Additional Info (Show More: CNIC, Email, Address, Ref By, Home Sample
  Collection + address, Remarks, Send Slip on WhatsApp, Print Lab Copy,
  Passport, Flight, Ward OUTDOOR, Status Routine, Patient Photo), selected-tests
  table (Test, Charges, Discount, Net Bill, Due, Urgent, Remove), totals
  (Total Bill, Total Discount % ↔ Total Discount kept in sync, Net Bill, Paid
  + payment mode Cash/Bank/JazzCash/Easypaisa/Bank Account/Card/Cheque/Online,
  Discount Reason, Balance), Clear Form / Save Booking. Billing is computed
  server-side: Net = Total − Discount; Balance = Net − Paid − Due Paid.
  Save → toast "Patient saved successfully." + Patient Saved modal (CASE ID,
  MRN, POS ID = MRN, barcode of the case ID, Qty 1, Print lab copy state,
  WhatsApp number, and "WhatsApp agent is not installed. How to install?"
  when `http://127.0.0.1:3001/status` does not answer). Booking creates a
  PENDING case; Collected shows "Yes" immediately (Phlebotomy disabled).
  **Case ID scheme:** `YYYYMMDD` + two-digit daily sequence
  (first booking on 29 Nov 2026 = `2026112901`, second = `2026112902`).
  **MRN scheme:** sequential per lab, starting after the seed patient
  (`4055934` → next new patient `4055935`, …); a booking whose phone matches
  an existing patient reuses (and updates) that patient.
- **Search** (`/search`, §3.3): all filters (Name, Phone, Case ID, Date
  From/To, Collection Point, Panel, Status, Consultants, Test, Payment,
  Print, Verify), Refresh, Show Filters; expandable rows (tests with
  Collected Yes/No, Urgent, status); row Actions: Edit only in Phase 1
  (Slip, Reports, Pay Dues arrive in Phase 2). No dead Export/Print buttons
  (those actions belong to Phase 2). Quick Search in the top bar navigates
  to Search filtered to the matching row.
- **Results** (`/results`, §3.5): same filters; expandable rows with Edit
  Test → "Edit Test Results" modal (patient/case header, Urgent toggle,
  Show/Hide History + History button, Print Format Standard/Range Chart,
  Signature dropdown with the 8 seeded doctors, per-parameter Result/Units/
  Ranges/Flag auto-computed LOW/NORMAL/HIGH/CRITICAL from ranges/Normal
  Range/Critical High/Low/Comments/Attach Image/Verify checkbox; single
  result field for Single-pattern tests). Save → "Result saved successfully."
  History shows previously saved results for the same parameter. All 21 CBC
  parameters from the §3.5 walkthrough are enterable (the CBC test carries
  28 sub-tests with adult-male reference ranges and critical limits).
- **Status flow:** booking → PENDING. Saving the last outstanding test's
  results → READY when the lab's Skip Verification toggle is ON (seed:
  `labs.skip_verification = 1`); when OFF, the case waits for Verification.
  The toggle is read from the labs row on every save — never hardcoded.
- **Verification** (`/verify`, §3.6): same filters; lists only cases with
  all results saved but not yet verified (0 records, "No records found",
  with Skip Verification ON); Verify moves a case to READY.
- **WorkList** (`/worklist`, §3.9): Date From/To, Collection Point, Panel,
  Test, Status (ALL / Pending / Verification / Ready / Printed); the case
  visibly moves PENDING → READY after result entry.
- **Critical** (`/critical`, §3.10): same filters as Search; every saved
  result outside its Normal Range, with expandable parameter details.
- **API** (`/api/v2`, JWT + permission): `/lookups`, `/tests/search`,
  `/lab-settings` (GET + PUT), `/patients/lookup`, `/cases` (POST create,
  GET list with all Search filters, GET one, PUT edit),
  `/results`, `/case-tests/:id/parameters`, `/case-tests/:id/history`,
  `/case-tests/:id/results` (POST save), `/verify` (GET + POST
  `/cases/:id/verify`), `/worklist`, `/critical`. All input validated;
  billing totals, flags and status transitions computed server-side.
- **Sidebar:** Dashboard, New Patient, Search, Results, Verification,
  WorkList, Critical — each permission-gated (Reception, Search, Result
  Entry, Verification, WorkList, Critical); direct navigation without the
  permission redirects to `/forbidden`.

## Phase 0 — what exists now

- MySQL schema (migrations) for every §6.5 entity: labs, operators +
  25-permission matrix, collection points, panels (+ per-test rates),
  consultants, patients, cases/bookings (+ billing fields + status flow
  PENDING → READY / VERIFIED / PRINTED / CANCELLED), tests, sub-tests,
  test packages, test sequences, formulas, outsource labs, inventory,
  expenses, support tickets, signatures.
- Auth: JWT, token in `localStorage` as `auth_token`, interceptor-style
  handling (401 logs out, 403 → `/forbidden`). Endpoints mirror the
  original: `GET /api/v3/Auth/env-url`, `POST /api/v3/Auth/login`
  (`{userid, password, labname, machineName, loginType}`), data APIs
  under `/api/v2`.
- Login page with the 5 login types (Lab / Reference / Panel / Patient /
  Support). Lab login and Patient login (Patient Number + Password) work.
  Reference / Panel / Support have no accounts and return a real
  "No account of this type" error — never a fake success.
- Dashboard (`/home`): lab banner, Agents row (WhatsApp install modal
  with the 5 steps from §4.1; Printer card polls `localhost:59160/status`
  with a 2-second timeout and shows a clear not-installed state instead
  of hanging on "Checking…"; Offline card), Patients and Samples cards
  (all 0 — no cases seeded). Quick Search in the top bar really searches
  patients/cases. Logout logs out all open tabs.
- Permission matrix gates every screen: the sidebar shows only screens
  the user has permission for, and opening one directly without the
  permission redirects to `/forbidden`.

**No-skip rule:** the sidebar shows ONLY screens that exist in this
phase (Phase 0: Dashboard only). It grows phase by phase as later
phases add their real screens. There are no "Coming Soon" /
"under-development" placeholder screens anywhere in this build.

## Seed data

`web/backend/scripts/seed.js` seeds departments (Haematology, Bio
Chemistry, and standard others), collection points DEMO + DEMO Lab,
panel DEMO (Cash Panel), the 13 consultants from §3.7, the 8 signature
doctors from §3.14, and the tests explicitly named in the PDF
(CBC Rs 900, CBC (Dengue) 900, Sputum Cytology 725, Stool C/S 2500,
CSF Glucose 125, Thrombophilia 11500, TORCH 9000, CREATININE (Serum)
400) plus the CBC collection test with its 28 sub-tests at unique
display numbers 1–28 (the original's duplicate 13/15 defect is
impossible here — enforced by a UNIQUE constraint). The full 992-test
catalog is managed via Test Setting (Phase 3). The seed catalog is
~127 generic standard lab tests (Lipid Profile, LFT, RFT, HbA1c, TSH,
Vitamin D, …) with typical Pakistani lab prices — seed data only,
editable via Test Setting; the lab adds its own full catalog. These
are NOT the vendor's 992-test list (which we do not have) and the
prices are not the vendor's prices.

Demo-only logins (change before any real use):

| Login type | User ID / Number | Password | Role |
|---|---|---|---|
| Lab | `demo demo` | `demo123` | Admin — all 25 permissions |
| Lab | `demo1122` | `demo123` | RECEPTION — Dashboard, Reception, Search, WorkList, Password |
| Patient | `4055934` | `patient123` | Online-report login |

Lab name in the seed is **Tayyah Medical Store** (rebrand, Phase 3; a
re-seed renames an older database's "Demo Lab" row in place).

## How to run

Prerequisites: Node.js 20+, npm, MariaDB/MySQL 10.11+.

```bash
# 1. Start MariaDB (this VM)
sudo service mariadb start
mysqladmin ping            # expect: mysqld is alive

# 2. Create the database + app user (once)
sudo mysql -e "CREATE DATABASE IF NOT EXISTS lims CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
sudo mysql -e "CREATE USER IF NOT EXISTS 'lims_app'@'localhost' IDENTIFIED BY 'lims_app_dev_pw';"
sudo mysql -e "GRANT ALL PRIVILEGES ON lims.* TO 'lims_app'@'localhost'; FLUSH PRIVILEGES;"

# 3. Backend
cd lims/web/backend
cp .env.example .env       # edit JWT_SECRET for anything beyond local dev
npm install
npm run migrate            # applies migrations/ in order, once each
npm run seed               # idempotent seed data
npm start                  # http://localhost:4000 (GET /health)

# 4. Frontend (new terminal)
cd lims/web/frontend
cp .env.example .env       # VITE_API_URL=http://localhost:4000
npm install
npm run dev                # http://localhost:5173
# production build + preview:
npm run build
npm run preview            # http://localhost:4173
```

## Environments

Config is `.env`-driven (`web/backend/.env`, `web/frontend/.env`).
Dev defaults work out of the box; staging/prod must set a real
`JWT_SECRET`, real DB credentials, and `CORS_ORIGINS` / `VITE_API_URL`
for their own hosts. `.env` files are never committed (see
`.gitignore`); ship `.env.example` files document every variable.

## Phase map

- **Phase 0** — repo, schema + seed, auth + 25-permission matrix, login → empty dashboard. VERIFIED 2026-11-29.
- **Phase 1** — booking, billing maths, Search, Results entry, WorkList, PENDING → READY, Critical. VERIFIED 2026-11-29: scripted walkthrough (`/tmp/verify-phase1.mjs`) run TWICE on fresh databases — 67 checks passed, 0 failed, both runs (login; TPO booking 900/90/810/810/0, MRN 4055934, case 2026112901; TP2 900/0/900/400/500; Search 2 cases; all 21 CBC results saved → READY; WorkList TPO Ready / TP2 Pending; Hb 8.2 LOW in Critical then corrected out; Skip Verification OFF → case waits in /verify → Verify → READY → toggle back ON; edit recomputes billing; demo1122 blocked from Results/Verify with 403; no token → 401). `npm run build` succeeds; API :4000 + frontend preview :4173 left running.
- **Phase 2 — Billing & reports (VERIFIED 2026-11-29):** Pay Dues modal on
  Search (live Balance, all 8 payment modes, overpayment rejected, toast
  "Cash updated successfully", `POST /cases/:id/pay-dues`); Slip Preview
  modal (Lab Copy + Patient Copy, QR "Track Online" to the online-report
  page, barcode, Print / WhatsApp / Download / Close) and Report Preview
  modal (A4 report, all parameter values with units/ranges/flags, active
  doctors' signatures, pathologist, footer "Electronically verified
  report…", "Printed by: <operator> at <date time>", 1/1, QR + barcode,
  Header/Footer/History toggles checked+disabled, Stamps toggleable;
  "No Test Ready to Print" before results); server-side PDFs with
  **pdfkit + qrcode + bwip-js** (pure JS, no browser, no desktop agent —
  slip 2-page A4, report 1-page A4, Summary 1-page A4; defects #1–3 fixed
  by design); Summary → Generate export (General Data, period, Group By
  Date; Sub Total / Total, Cash Received, Online Payment, "Generated on");
  `/reports` screen (§3.28, permission "Reports") with all filters incl.
  Dues Only. **Inclusion rule (documented here and in the API):** a case
  is listed when it is not cancelled AND has at least one saved result OR
  any payment recorded (Paid > 0 or Due Paid > 0) — so AA (no results, no
  payment) is excluded while Test Patient Two (PENDING, Paid 400) is
  listed; Dues Only narrows to Balance > 0. **Security fix (§5 #16):**
  the slip NEVER prints the patient's online-report login — access is via
  the QR link only; the original's typos (§5 #17) are not reproduced.
  **Lab Setting gate:** when `allow_print_with_balance` is OFF and the
  case has Balance > 0, Print and PDF download are blocked server-side
  (403) with a clear reason (default ON, matching the demo; settable via
  `PUT /lab-settings`). Agent behaviour: no agent → Print returns
  "Printing Agent is not installed" (503), WhatsApp returns "Agent not
  installed, Please install agent to send via WhatsApp" (503) with Send
  PDF / Send Link disabled; agent answering → its real `/send` / print
  result is reported, never faked. (The vendor's print-job endpoint was
  never documented — PDF §4.3 — so the up-path attempts POST /print and
  reports the agent's real response; Phase 4 pins the exact contract
  with our own Electron agent.) Sidebar now also shows Reports
  (permission "Reports"). Verification: scripted walkthrough
  (`/tmp/verify-phase2.mjs`) run TWICE on fresh DBs — 40/42 then 42/42
  (the 2 first-run misses were the script entering 24 CBC values instead
  of the 21 in §3.5; fixed in the script, not the code). PDFs verified
  with pdftotext: slip 11,760 bytes (LAB + PATIENT COPY, no password,
  no typos), report 8,457 bytes (A4, 1 page, 21 values, 3 signatures),
  summary 2,277 bytes (Sub Total/Total 2200/90/2110/1710/400, Cash
  Received 1710.00, Online Payment 0.00). New env var `PUBLIC_APP_URL`
  (frontend origin for the QR link; default http://localhost:4173).
  Zip uploaded to Drive per the standing rule: TayyahLab Pro / Phase 2 /
  TayyahLab-Pro-Phase-2.zip.
- **Phase 3** — Operators, Collection Points, Panels, Panel Authorization, Test Prices (~127-test seed catalog), Test Setting, Test Packages (real picker), Test Sequence (validated unique), Formulas (really evaluating), Out Source Labs, Signature, Lab Setting (all 3 tabs), password change. VERIFIED 2026-11-29: scripted walkthrough (`/tmp/verify-phase3.mjs`) run TWICE on fresh DBs — see the verification log in the phase report (rebrand, operator login/permissions, collection point + panel, test-price edit + pagination, panel authorization incl. copy/delete rate list, test add/edit/toggle, package in booking, sequence duplicate rejection, formula evaluation via API, outsource add/delete, signature save + image upload, lab-setting persistence across re-login, password change + sign-out + re-login). `npm run build` succeeds; API :4000 + frontend preview :4173 left running.
- **Phase 4** — Electron agents (WhatsApp 127.0.0.1:3001 contract, Printing localhost:59160) + offline mode (`offline-pc-app/`). VERIFIED 2026-11-29: both agents start under Electron (Xvfb) and answer their contracts; WhatsApp `/status` honestly reports not-configured without Meta credentials (the ONE known blocker — phone number ID + API token needed from Azan, never invented); `/render` writes real PDFs to Desktop/"PDF Reports" and "PDF Bills"; Printing Agent renders slip/report/barcode jobs to files (no physical printer on this VM — status `saved-to-file`, never a fake "printed") and HTML thermal printing works via CSS `@page`; web Print click-path reaches the agent (slip PDF 11,768 B verified with pdftotext); dashboard `/agents/status` shows WhatsApp installed-but-not-configured + Printer connected; update checks verified against local test manifests (both agents download 9.9.9 with hash verification; backend default manifests report "up to date"); offline loop verified end to end (cloud API stopped → local booking case 2026112901 on :4001 → cloud restarted → sync → case + patient in `lims_cloud`, 0 pending; stale push → `conflict-server-wins`, server total kept at 900; re-sync idempotent). `npm run build` succeeds; API :4000 + frontend preview :4173 left running.
- **Phase 5 — Polish (VERIFIED 2026-11-29):** Expenses with a real Vendors entity (the original's Add Expense could never save — its vendor list was empty; vendors are now create/edit/delete and expenses link to them; filters From/To, Vendor, Purpose, Invoice; period totals); Inventory (items CRUD, IN/OUT transactions with a running balance per item and balance_after on every transaction, OUT beyond balance refused, low-stock threshold + expiry warnings shown on the Dashboard and the Inventory screen); Account Reports — all 8 tabs with real DB data (Department, Workload incl. a Refund column allocated per test so rows add up to case totals, Expense, Outsource, C-Points, Panels, Share from the consultant's %/fixed share, Account with the original's collection-point gate — "Please select a collection point first" — and daily Paid / Due Received / Dues / Expenses / Cash rows); Support tickets (create/list/reply/close with a reply thread; PENDING → IN_PROGRESS on reply; closed tickets cannot be reopened or replied to); **LIS — built as a REAL module** (analyser registry: CSV File / TCP Socket / Serial; Test Connection really probes — TCP socket connect, file readability, Serial honestly reports no serial port on this server; CSV result import with a preview step that matches rows against real cases/tests/parameters, then imports with the same flag computation and status flow as manual result entry); Phlebotomy wired to the Lab Setting "Enable Phlebotomy" toggle (OFF → the screen shows only "Phlebotomy is disabled for this lab" and booking hides the home-collection fields; ON → booking shows them, home-sample tests start uncollected, and the Phlebotomy screen lists them with Mark Collected); Refund flow (Search → Refund: partial/full, over-refund refused, paid/due_paid/balance updated, audit-logged, visible in the Workload Refund column); SMS/email settings (provider, sender, templates; credentials write-only and never returned; test-send honestly reports not-configured / real Twilio result / SMTP reachability — sending stays disabled until real provider credentials exist, none invented); Backup/restore (real mysqldump download; restore validated — known tables only, DROP DATABASE/GRANT/etc. rejected — and only applied after explicit confirmation; audit log shown on the screen); redirect routes resolved to real screens (see below); References/Consultants CRUD added (§3.7 — its save was blocked in the original and missing from this rebuild's sidebar); /components kept as a dev-only gallery, reachable by direct URL only, never in the sidebar, labelled dummy data. Verification: scripted walkthrough (`/tmp/verify-phase5.mjs`) — 59 checks, 0 failed (vendors/expenses incl. no-vendor rejection, inventory IN/OUT/balance/low-stock warnings, all 8 report tabs incl. the Account gate, ticket lifecycle incl. closed-ticket reply refusal, LIS preview 1 matched / 2 failed + import feeding the report, phlebotomy toggle on/off changing booking + collection, refund partial 300 then full 510 with balances, SMS/email honest not-configured, backup = real mysqldump, restore rejects DROP DATABASE and unconfirmed restores, RECEPTION 403 on Expenses/Backup, slip PDF regression); plus a real backup→restore round-trip (16 cases, 4 vendors, 9 refunds, 5 tickets intact afterwards) and a results regression (Creatinine 2.2 → HIGH flag, case READY, in Critical, report PDF 7,397 B, Pay Dues to zero). `npm run build` succeeds; API :4000 + frontend preview :4173 left running. Migration: `web/backend/migrations/005_phase5.sql` (vendors, ticket_replies, analysers, analyser_imports, case_refunds, audit_log, notification_settings, labs.enable_phlebotomy, cases.collected_by/collected_at, expenses.vendor_id+category, inventory low-stock threshold + balance_after).
  - **Redirect-route decisions (Appendix A, Phase 5):** /copy-templates → /lab-setting (slip/report templates live there); /labs → /lab-setting; /tickets and /support-portal → /support (the ticket list lives there); /patient → /home (the original's own behaviour, kept); /reference → /consultants (the References screen); /subscription-expired → a real Subscription screen (status Active, no expiry configured — self-hosted, stated plainly, never invented); /delete-lab-data → a real Admin-only purge screen (scope Clinical or All, type DELETE + exact lab name to confirm, operators/settings/lab never deleted, audit-logged); /under-development no longer exists — nothing in the app redirects to a "Coming Soon" page.
- **Phase 6 — Testing & launch (VERIFIED 2026-11-29):** Deep per-feature checklist in `docs/PHASE6-CHECKLIST.md`. PDF walkthroughs repeated end-to-end (Test Patient One CBC 900/90/810/810/0, Test Patient Two 900/0/900/400/500 → Pay Dues 500 to zero, overpay 501 rejected, P6-AA Creatinine 400/0/400/0/400; 21 CBC values → READY; Critical Hb 8.2 LOW corrected to 15.0 and cleared; all 8 Account Report tabs with correct figures; price edit CBC 900→901→900). Full regression: Phase 6 script **199/199** (run 7, log in `phase6-evidence/run7.log`), Phase 5 re-run **59/59**, Phase 1 re-run 64/67 (the 3 misses are fresh-DB assumptions on the live DB, not app bugs — see checklist §11). All §3 screens (§3.1–§3.30) exercised with real data and DB confirmation; all 39 Appendix A routes resolve to real screens/redirects; every Appendix B API called (happy path + one error path) with a real token. **Fixes:** migration `006_phase6.sql` (3 composite indexes); offline sync key-collision bug (MRN/case_id are per-database sequences — a colliding offline record used to overwrite a *different* live case/patient; now conflict-server-wins with the children held, never applied to the wrong row — collision test 8/8, clean sync 4 applied / 0 conflicts; damage from the first sync fully repaired from backup); `PUT /cases/:id` returned `duePaid: 0` / wrong balance (now re-reads the persisted row); `offline/sync.js` entity allowlist + `patient_mrn` guard + positional result matching. **Agents proven headless (Xvfb):** WhatsApp `/render` produced a real 1-page PDF (14,148 B) and `/send` honestly fails without Meta credentials (still needed from Azan — never invented); Printing `/print` HTML produced a real 1-page PDF (13,673 B) and barcode/pdfBase64 jobs save real files (no printer on the VM — honestly `saved-to-file`). **Offline loop** repeated end-to-end on current code (local booking → sync → cloud has it, 0 pending). **Fresh-install test:** VM rebuild wiped MariaDB entirely — all 6 migrations applied cleanly on a fresh DB, backup restored (54 cases intact), smoke 20/20; `scripts/reset-db.sh` added and tested end-to-end (found and fixed its own grant bug). **Security review:** no patient passwords/credentials on slips/reports (pdftotext 0 matches), no `password_hash` ever returned, JWT on all non-login routes, SQL-injection probes clean, no secrets in the repo. **Performance:** frontend build succeeds (dist 416 KB, 103.6 KB gzip JS). Docs: `docs/DEPLOYMENT.md`, `docs/BACKUP.md`, `docs/PHASE6-CHECKLIST.md`. API :4000 + frontend :4173 left running.
  - **Test catalog — honest fact:** the seed catalog is **127 generic standard tests (8 named + 119 generic; CBC has 28 sub-tests), NOT the vendor's 992**. Pagination was verified against the real catalog. Do not claim 992 tests exist.
  - **Sync key-collision rule (Phase 6):** MRN and case_id are per-database sequences. A push with the same key but a different person (name + phone both differ) or a different patient MRN is a collision, not an update — the server row is kept, the push returns `conflict-server-wins`, and the record's children are held. Re-key the local record to sync it.
  - **Case ID limit:** case IDs are `YYYYMMDD` + a 2-digit daily sequence — they overflow to 3 digits after 99 cases/day in one database (observed `20261129100`).
  - **OPEN ITEM — browser click-through (no live browser in the verification environment):** the parent must click through in a real browser — login, dashboard, booking, search, results, Pay Dues, slip preview, all admin screens (§3.13–§3.25), and the Phase 5 screens (Expenses, Inventory, Support, LIS, Phlebotomy, Backup). API + DB verification is done; the visual pass is not.
  - **Note — DB reset 2026-11-29 08:47:54:** after verification passed, the parallel mobile worker restored the pre-rebuild backup into the live `lims` DB (to verify its own data after the restore), wiping the P6R smoke bookings and the clean-sync case. All verification evidence survives in `phase6-evidence/` (run logs, PDFs, `backup-post-rebuild.sql`); the live DB is at the clean 54-case backup state. See `docs/PHASE6-CHECKLIST.md` §12 before re-running any verification script against the live DB.
- **Mobile** — Flutter app in `mobile-app/`, same backend API. Delivered during Phase 6 by the mobile worker: login (all 5 login types), dashboard, search, case detail (Pay Dues, Verify), booking, results, worklist/critical. Verified in Phase 6: `flutter analyze` clean, `flutter test` **18/18** (billing maths pinned to the web-verified numbers; API client mocked tests; login widget tests), and every endpoint the app calls was exercised live against this API. **Not verified:** running the app UI on a phone/emulator — open item for the parent.
- **Coordinator fix 2026-11-29 (after Phase 6, before final delivery) — strict READY rule:** a Collection test used to count as "resulted" when ANY one result row existed, so saving a single CBC parameter flipped the whole case to READY (found by the mobile worker: one WBC value → READY). That is now fixed — a Collection test is resulted only when EVERY sub-test has a result row (shared `COLLECTION_RESULTED` SQL in `web/backend/src/routes/clinical.js`, used by the status recompute, the Verification listing, and the LIS import, so the three paths cannot drift). The seeded CBC has 28 sub-tests, so the old "21 CBC values → READY" walkthrough assertions are superseded: 21 values now correctly leave the case PENDING; all 28 → READY. **Second fix in the same pass:** synced results never advanced the cloud case status — `POST /api/v2/sync/push` now recomputes the case status after every applied `case_results` row, exactly like a local save. Verification: `~/workspace/pathcare/verify-ready-fix.mjs` — **30/30** (manual 1/28 → PENDING, 28/28 → READY; single-pattern test → READY; LIS partial → PENDING, full → READY; sync-push partial → PENDING, full → READY; Skip OFF → PENDING + listed in /verify → Verify → READY; skip setting restored). Regression re-run after the fix: smoke `phase6-evidence/smoke-post-rebuild.mjs` **20/20** (updated to fill all 28 CBC parameters), sync collision test **8/8**.
