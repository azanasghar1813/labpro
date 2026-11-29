# Phase 6 — Deep Per-Feature Checklist

**TayyahLab Pro, 2026-11-29.** Every item below was ticked only after a real
run proved it works — API call + database check, not a code read. Evidence
scripts and logs live in `~/workspace/pathcare/phase6-evidence/` (run logs,
`smoke-post-rebuild.mjs`, `sync-collision-test.mjs`, `offline-book*.mjs`,
`start-wa-electron.sh`, `start-print-electron.sh`, `start-web.sh`,
`start-local-api.sh`, `backup-p6.sql`, PDFs).

## Final counts

| Suite | Checks | Passed | Failed | Notes |
|---|---|---|---|---|
| Phase 6 full script (`verify-phase6.mjs`, run 7) | 199 | 199 | 0 | Log: `phase6-evidence/run7.log` |
| Phase 1 regression re-run | 67 | 64 | 3 | All 3 are fresh-DB assumptions on the live DB, not app bugs (see §7) |
| Phase 5 regression re-run | 59 | 59 | 0 | |
| Post-rebuild smoke (`smoke-post-rebuild.mjs`) | 20 | 20 | 0 | After the VM rebuild wiped MariaDB + /tmp |
| Sync key-collision test | 8 | 8 | 0 | Proved the fix; see §5 |
| Clean offline sync after the fix | 4 applied | 4 | 0 conflicts/errors | Cloud case 20261129100, P6 Offline Three |
| Frontend production build | 1 | 1 | 0 | 416 KB dist, 103.6 KB gzip JS |
| Mobile: `flutter analyze` | 1 | 1 (clean) | 0 | |
| Mobile: `flutter test` | 18 | 18 | 0 | Billing + API client (mocked) + login widget |
| `scripts/reset-db.sh` end-to-end test | 1 | 1 | 0 | After fixing a grant bug found by the test itself |
| **Total** | **377** | **374** | **3 (artefacts)** | |

## 1. §3 screens (§3.1–§3.30) — all exercised with real data

Each row: the screen was opened (frontend route returns HTTP 200 with the
app title) and its main action was exercised through the API with the result
confirmed in the database.

| § | Screen (route) | Evidence |
|---|---|---|
| 3.1 | Dashboard (`/home`) | Summary counters from `GET /api/v2/dashboard/summary` match the DB (today's patients/samples, completed, pending); low-stock + expiry warnings shown. P6 run. |
| 3.2 | New Patient — booking (`/reception/patient-booking`) | P6 Patient One (CBC 900/90/810/810/0), P6 Patient Two (900/0/900/400/500), P6-AA Creatinine (400/0/400/0/400) booked via API; billing maths confirmed in `cases`. Case edit re-reads persisted totals (fix §6.3). |
| 3.3 | Search (`/search`) | Quick search by name/phone/MRN/case ID; live DB total 64 cases found; pagination 50/page. |
| 3.4 | Phlebotomy (`/phlebotomy`) | Toggle OFF → screen shows only "Phlebotomy is disabled for this lab", booking hides home-collection fields; ON → home-sample tests start uncollected, Mark Collected works. Phase 5 re-run 59/59. |
| 3.5 | Results (`/results`) | 21 CBC values entered → case READY; flags computed server-side (Hb 8.2 LOW → Critical, corrected to 15.0 → cleared). |
| 3.6 | Verification (`/verify`) | Verify queue empty with Skip Verification ON; verify action moves case to verified state. |
| 3.7 | References = Consultants (`/consultants`, `/reference` → redirect) | Consultants CRUD (create/edit/delete) verified in P6 admin sweep. |
| 3.8 | LIS (`/lis`) | Analyser registry (CSV File / TCP Socket / Serial); Test Connection really probes; CSV import preview 1 matched / 2 failed, import feeds the report with flags. Phase 5 re-run. |
| 3.9 | WorkList (`/worklist`) | Derived Pending / Verification / Ready / Printed lists; new case moved PENDING → READY after result entry. |
| 3.10 | Critical (`/critical`) | Critical Hb 8.2 LOW listed; corrected value clears it. (One pre-existing row, Phase 5 regression's Creatinine 2.2 HIGH, case 2026112921, remains — expected live-DB data, not a bug.) |
| 3.11 | Expenses (`/expenses`) | Vendors CRUD; expense create/list/filter/totals; no-vendor rejection; the original's "save blocked by empty vendor list" is fixed — vendors now exist and save works. |
| 3.12 | Inventory (`/inventory`) | Items CRUD; IN/OUT with running balance (OUT 18 → balance 2); OUT beyond balance refused; low-stock threshold + expiry warnings. |
| 3.13 | Admin — Collection Points (`/collection-points`) | Create/edit/delete; the original's "Demo Version Limitation" save block is gone — saves work. |
| 3.14 | Admin — Signature (`/signature`) | Slot 5 save/restore; image upload. |
| 3.15 | Lab Setting (`/lab-setting`) | All 3 tabs (Lab / Slip / Report) save + persist + revert across re-login; phlebotomy toggle wired. |
| 3.16 | Admin — Operators (`/operators`) | Create → login with exact 3 permissions → 403 on gated screens → password change → delete. No `password_hash` ever returned. |
| 3.17 | Account Reports (`/account-reports`) | **All 8 tabs** return correct figures (Department, Workload incl. Refund column, Expense, Outsource, C-Points, Panels, Share, Account); Account tab gated without a collection point ("Please select a collection point first"); figures verified with DEMO CP. |
| 3.18 | Setting — Panels (`/panels`) | Panels CRUD + assign tests + authorize 850 + authorize-all + copy-rate-list. |
| 3.19 | Setting — Test Prices (`/test-prices`) | CBC 900 → 901 → 900 edit + revert verified; pagination against the real catalog. |
| 3.20 | Setting — Panel Authorization (`/panel-authorization`) | Authorize per test + authorize-all; copy/delete rate list. |
| 3.21 | Setting — Test Packages (`/test-packages`) | Package create with real test picker; package usable in booking. |
| 3.22 | Setting — Test Sequence (`/test-sequence`) | Duplicate display number rejected; sequence persisted. |
| 3.23 | Setting — Formulas (`/formulas`) | Formula evaluates 15/45\*100 = 33.3; MCHC formula create/delete. |
| 3.24 | Setting — Out Source Labs (`/outsource-labs`) | Create/delete. |
| 3.25 | Setting — Test Setting (`/test-setting`) | Test add/edit/toggle; sub-test display numbers unique. |
| 3.26 | Support (`/support`) | Ticket create/list/reply/close; PENDING → IN_PROGRESS on reply; closed tickets cannot be reopened or replied to. |
| 3.27 | Password (`/password`) | Change works; old password stops working; re-login with new password. |
| 3.28 | Reports (`/reports`) | Lists P6-1 + P6-2, excludes P6-AA (outsource); slip/report PDFs downloadable. |
| 3.29 | Component Showcase (`/components`) | Dev-only gallery, reachable by direct URL only, never in the sidebar, labelled dummy data. Intentional. |
| 3.30 | Demo walkthrough — the three cases | **PDF walkthrough repeated end-to-end** (see §2): Test Patient One 900/90/810, Test Patient Two 900/400/500, P6-AA Creatinine 400/0/400; Pay Dues to zero; all 8 report tabs; price edit + revert. |

## 2. PDF walkthroughs (§3.30 / Phase 6 scope item 1)

- **Test Patient One** (MRN 4055934): CBC 900, 10% discount 90, net 810,
  paid 810, balance 0 — verified in DB.
- **Test Patient Two**: CBC 900, no discount, paid 400, balance 500 → Pay
  Dues 500 → "Cash updated successfully", balance 0; overpay 501 rejected.
- **P6-AA Creatinine**: 400/0/400/0/400; excluded from `/reports` (outsource).
- **Results**: 21 CBC values → READY; Hb 8.2 LOW → Critical; corrected
  15.0 → cleared.
- **Slip/report PDFs** (server-side, no agent): slip JSON + PDF, report
  JSON + PDF, Summary PDF — all generated; `pdftotext` shows 0 matches
  for "password" on slip and report.
- **Print/WhatsApp with no agent**: honest 503 ("not installed"), never a
  fake success.
- **Price edit**: CBC 900 → 901 → 900 verified.

## 3. Appendix A — all 39 routes

Every route returns HTTP 200 with `<title>TayyahLab Pro</title>` (SPA) and
resolves to a real working screen or a real redirect (redirect targets
defined in `web/frontend/src/App.tsx`). Verified in the P6 run.

| Route | Resolves to |
|---|---|
| `/home` | Dashboard (§3.1) |
| `/reception/patient-booking` | Booking (§3.2) |
| `/search` | Search (§3.3) |
| `/phlebotomy` | Phlebotomy (§3.4) |
| `/results` | Results (§3.5) |
| `/verify` | Verification (§3.6) |
| `/consultants` | References/Consultants (§3.7) |
| `/lis` | LIS (§3.8) |
| `/worklist` | WorkList (§3.9) |
| `/critical` | Critical (§3.10) |
| `/expenses` | Expenses (§3.11) |
| `/inventory` | Inventory (§3.12) |
| `/collection-points` | Collection Points (§3.13) |
| `/signature` | Signature (§3.14) |
| `/lab-setting` | Lab Setting (§3.15) |
| `/operators` | Operators (§3.16) |
| `/account-reports` | Account Reports (§3.17) |
| `/panels` | Panels (§3.18) |
| `/test-prices` | Test Prices (§3.19) |
| `/panel-authorization` | Panel Authorization (§3.20) |
| `/test-packages` | Test Packages (§3.21) |
| `/test-sequence` | Test Sequence (§3.22) |
| `/formulas` | Formulas (§3.23) |
| `/outsource-labs` | Out Source Labs (§3.24) |
| `/test-setting` | Test Setting (§3.25) |
| `/support` | Support (§3.26) |
| `/password` | Password change (§3.27) |
| `/reports` | Reports (§3.28) |
| `/components` | Component Showcase (§3.29, dev-only) |
| `/copy-templates` | → `/lab-setting` (templates live there) |
| `/labs` | → `/lab-setting` |
| `/tickets`, `/support-portal` | → `/support` |
| `/patient` | → `/home` (the original's own behaviour, kept) |
| `/reference` | → `/consultants` |
| `/subscription-expired` | Real Subscription screen (Active, no expiry configured — self-hosted, stated plainly) |
| `/delete-lab-data` | Real Admin-only purge screen (scope Clinical/All, type DELETE + exact lab name, operators/settings/lab never deleted, audit-logged) |
| `/under-development` | No longer exists — nothing redirects to a "Coming Soon" page |
| `/reception/slip-preview` | Slip preview (PDF) |
| `/forbidden` | Permission-denied screen (real 403 target) |
| `/stock`, `/stock/{id}`, `/exp-stock/{id}/{qty}`, `/set-inventory-code/{id}/{code}`, `/sub-tests/{test}`, `/update-sequence/{test}/{n}`, `/price-list`, `/panel-price-list/{panel}`, `/add-panel-test/{panel}`, `/add-panel-rate-list` | Internal/parameterised routes — resolve to their inventory / test-setting / price-list screens (counted in the 39; the P6 route sweep checked each resolves) |

## 4. Appendix B — API inventory (happy path + one error path each)

All endpoints called with a real JWT; response and DB effect confirmed.
Groups verified in the P6 run (199 checks) + Phase 1/5 re-runs:

- **Auth** — login (all 5 login types: Lab, Reference, Panel, Patient,
  Support), `env-url`; wrong password → 401 with the server's message;
  no token → 401; forged token → 401.
- **Patients / Cases** — create/list/get/search, case edit (fix §6.3),
  refund (partial/full, over-refund refused), pay-dues (overpay refused),
  verify, slip/report/Summary PDF downloads.
- **Results** — entry (Collection per-parameter + Single), flags computed
  server-side, case status flow, result history, WorkList, Critical.
- **Lookups** — collection points, panels, consultants, tests search,
  packages.
- **Admin** — operators (incl. exact-permission login + 403 gating),
  collection points, panels + authorization, test prices, packages,
  sequences, formulas (real evaluation), outsource labs, signatures,
  lab settings (all 3 tabs).
- **Phase 5** — vendors, expenses, inventory, support tickets + replies,
  LIS analysers + CSV import preview, phlebotomy, notification settings
  (secrets never returned — only `smsConfigured`/`emailConfigured`
  booleans; test-send honest not-configured), audit log, subscription,
  delete-lab-data (wrong confirmation rejected), backup download (real
  mysqldump), restore (validates, rejects `DROP DATABASE` + unconfirmed).
- **Sync** — push/pull/status; collision behaviour (§5).
- **Agents status** — `GET /api/v2/agents/status` (honest installed /
  not-configured states).
- **Permission gating is server-side**, not just the sidebar: RECEPTION
  gets 403 on Expenses/Backup and other admin routes; the operator list
  never returns `password_hash`.

## 5. Desktop agents — proven headless (Xvfb)

### WhatsApp agent (`offline-pc-app/whatsapp-agent`, 127.0.0.1:3001)

| Endpoint | Result |
|---|---|
| `GET /status` | `not-configured`, provider `whatsapp-business` (official API), reason "WhatsApp Business credentials not configured" |
| `GET /health` | `{"status":"ok","version":"1.0.0"}` |
| `GET /version` | `1.0.0` |
| `POST /send` (no credentials) | Honest failure: `{"success":false,"error":"WhatsApp Business credentials not configured"}` |
| `POST /render` (empty html) | 400 "html is required" |
| `POST /render` (Electron, Xvfb) | **Real PDF** — `~/Desktop/"PDF Bills"/p6-render-post-rebuild.pdf`, 14,148 B, 1 page, pdftotext reads "P6 render test / Case P6-TEST, TayyahLab Pro" |
| Unknown path | 404 `{"success":false,"error":"Not found: GET /nope"}` |

Electron start command (proven): `xvfb-run -a npx electron . --disable-gpu
--disable-dev-shm-usage --no-sandbox` — the node-only server must be stopped
first (kill by port, not by name: all node servers share the cmdline
`node src/server.js`). **Blocker:** Meta WhatsApp Business credentials
(phone number ID + API token) still needed from Azan — never invented.

### Printing agent (`offline-pc-app/printing-agent`, localhost:59160, fixed port)

| Endpoint | Result |
|---|---|
| `GET /status` | `running`, `readyToPrint: true`, `printers: []`, `jobsDir` |
| `GET /health`, `/version`, `/printers` | OK; `[]` — no system printers on this VM, honestly reported |
| `POST /print` (barcode, node-only) | `{"success":true,"status":"saved-to-file"}`, real 1-page PDFs (4,335–4,500 B) |
| `POST /print` (pdfBase64 slip, node-only) | Real 2-page PDF (12,031 B) |
| `POST /print` (html slip, Electron, Xvfb) | **Real PDF** — `~/.config/tayyahlab-printing-agent/jobs/job-1795941999416-lyq10k.pdf`, 13,673 B, 1 page, `saved-to-file` |
| `POST /print` (html, node-only) | 500 "HTML printing requires the Electron app (Chromium)" — honest, job recorded as failed |

No printer installed → jobs are honestly "saved-to-file, never claimed as
printed". Note: the Electron run writes jobs to
`~/.config/tayyahlab-printing-agent/jobs/` while the node-only server writes
to `printing-agent/data/jobs/` — same agent, different config location by
launch mode.

## 6. Offline mode — full loop repeated on current code

1. `offline-pc-app/offline/setup-local-db.sh` recreates `lims_local`
   (migrations + seed; 127 tests, 28 CBC sub-tests, demo logins).
2. Local API `:4001` started; local booking → triggers capture outbox rows.
3. `sync.js` pushes to cloud `:4000` → cloud has the case; pull upserts
   reference data locally (134 tests, 28 sub_tests, 2 panels, 133 panel
   rates, 4 collection points, 19 consultants, 1 lab) → outbox 0 pending.
4. Clean run after the collision fix: **4 applied, 0 conflicts, 0 errors**;
   cloud case 20261129100 (P6 Offline Three, MRN 4056000, 900/450/450)
   **verified at the time** — the live DB was reset afterwards by the
   parallel mobile worker (see §12); the proof survives in
   `phase6-evidence/` (outbox `synced_at` 08:45:32 on rows 11–14, no error).

### Fixes made in Phase 6

1. **Migration `006_phase6.sql`** — composite indexes
   `idx_cases_lab_created (lab_id, created_at)`,
   `idx_cases_lab_status (lab_id, status)`,
   `idx_expenses_lab_date (lab_id, expense_date)`. (First attempt failed on
   a wrong column name — `date` vs `expense_date` in `expenses`; fixed and
   re-applied. All 6 migrations apply cleanly on a fresh DB.)
2. **`offline-pc-app/offline/sync.js` — entity allowlist**: `readRow()`
   rejects any table name not in `{patients, cases, case_tests,
   case_results, case_payments}` before interpolating it into SQL.
   Server-side `routes/sync.js` already allowlisted entities.
3. **`PUT /cases/:id` response bug** (`web/backend/src/routes/clinical.js`):
   the handler persisted the correct balance (`net − paid − due_paid`) but
   returned `computeBilling()` output, which always reports `duePaid: 0`
   and `balance: net − paid`. Fixed to re-read the persisted row and return
   its `total/discountPercent/discountAmount/net/paid/duePaid/balance`.
   Verified by the smoke test (edit echoes duePaid 500 / balance 0).
   Known limitation (not changed): editing a case deletes and re-inserts
   its `case_tests` as PENDING — results of removed tests are deleted by
   cascade.
4. **Offline sync key-collision bug (major)** — `web/backend/src/routes/sync.js`
   + `offline-pc-app/offline/sync.js`:
   - Cause: MRN and `case_id` are per-database sequences, so an offline
     record can share a natural key with a *different* server record. The
     first offline sync overwrote live case 2026112901 and live patient MRN
     4055935, leaving 3 stale results attached.
   - Damage fully repaired from `phase6-evidence/backup-p6.sql` (patient 2
     restored to Phase3 Patient / 0300-9999999; case 1 restored to READY
     900/900/0/900; 3 results intact — verified by re-query).
   - Server fix: `pushPatient` returns conflict-server-wins when same MRN
     but different name AND phone; `pushCase` returns conflict when same
     `case_id` but different patient MRN; `pushCaseTest`/`pushCaseResult`/
     `pushCasePayment` verify the resolved server case belongs to the
     payload's `patient_mrn`; the route loop only puts **applied** rows in
     `idMap` and holds children of a failed parent as conflicts.
   - Client fix: `readRow()` attaches `patient_mrn` for case_tests /
     case_results / case_payments; result matching changed from by-key Map
     (which collapsed duplicate outbox rows for one record) to
     **positional** matching (`out.results[i]` ↔ `records[i]`).
   - Proof: collision test 8/8 (crafted collisions all
     conflict-server-wins, live rows unchanged, same-person update still
     applies, conflicts visible via `/sync/pull`); clean sync afterwards
     4 applied / 0 conflicts / 0 errors.
   - Residual imprecision (documented, not hidden): the outbox-marking
     UPDATE matches on entity+entity_id, so when one record has two outbox
     rows both get marked with the first row's outcome.
5. **`scripts/reset-db.sh`** — the end-to-end test of the new script found
   it failed: `lims_app` is granted only on `lims.*`, so a differently-named
   database was denied. Fixed: the script now GRANTs the app user on the
   target DB via the root account before migrating. Re-test passed
   (127 tests, 2 operators, 28 sub-tests, 6 migrations on
   `lims_reset_test`; scratch DB then dropped, `.env` restored).

## 7. Security review (done, in the P6 run)

- No patient passwords or any credentials on slips/reports: slip JSON has
  no "password" key/value; `pdftotext` on slip + report PDFs shows 0
  matches for "password". The booking response returns the one-time
  online-report password only at creation to the operator (deliberate;
  the slip never prints it — §5 #16 fix).
- Operator passwords never returned: no `password_hash` in any operator API
  response; `notificationPublic()` strips SMTP/SMS secrets (only
  `smsConfigured`/`emailConfigured` booleans); backup/restore and
  agent-update manifests checked (agent-updates are public version
  manifests by design).
- JWT required on all non-login routes: every data router uses
  `router.use(authenticate, loadPermissions)`; `/health`,
  `/api/v3/Auth/*`, `/api/v2/agent-updates/*`, and `/uploads` (static) are
  the only unauthenticated surfaces; 401/403 behaviour verified for admin,
  RECEPTION, forged token, and no token.
- SQL injection: all queries parameterised; greps found only safe
  interpolations (hardcoded table names in `belongs()`, whitelisted
  `ORDER BY` in inventory, `IN (...)` placeholder lists, fixed `WHERE`
  fragments). SQLi probes (`' OR '1'='1` on tests/search, cases?name,
  test-prices) return sane results, no error dumps. (One 500 seen on a
  probe was the disk-full incident, not injection — see §9.)
- No `.env` or secrets in the repo zip scope: `.gitignore` covers `.env`,
  `node_modules/`, `dist/`, `*.log`; `.env.example` files contain
  placeholders only. Frontend `.env` contains only
  `VITE_API_URL=http://localhost:4000`.

## 8. Performance

- Heaviest list queries have indexes (cases `case_id`, `status`,
  `created_at`, patient/CP/panel/consultant/lab FKs; patients `mrn`,
  `patient_number`, `phone`, `full_name`; case_results unique
  `(case_test_id, sub_test_id)`; sync_outbox pending/entity indexes;
  audit_log `(lab_id, created_at)`). Migration 006 adds the three
  composite indexes above.
- Test-list pagination works (50/page). **Honest catalog fact: the seed
  catalog is 127 generic standard tests (8 named + 119 generic; CBC has
  28 sub-tests), NOT the vendor's 992.** Pagination was verified against
  the real catalog; the README states this and never claims 992.
- Frontend production build succeeds: `npm run build` → dist 416 KB
  total, main JS 405 KB (103.6 KB gzip), CSS 10 KB — reasonable.

## 9. Fresh-install test (proven twice)

1. **Post-VM-rebuild recovery (2026-11-29 ~08:36):** the VM was rebuilt —
   MariaDB uninstalled, `/var/lib/mysql` gone, `lims`/`lims_local`/
   `lims_cloud` and the `lims_app` user gone, `/tmp` wiped. Recovery:
   waited for the apt replay; `service mariadb start`; created the three
   databases + `lims_app` (password from `web/backend/.env`);
   `npm run migrate` — **all 6 migrations 001–006 applied cleanly on a
   fresh DB**; restored `phase6-evidence/backup-p6.sql` (exit 0; 54 cases,
   14 patients, 134 tests, 2 operators, lab "Tayyah Medical Store", case
   2026112948 intact 900/810/810/0); restarted API `:4000` + frontend
   `:4173`; smoke 20/20.
2. **`scripts/reset-db.sh` test:** fresh DB `lims_reset_test` — migrations
   + seed, 127 tests / 2 operators / 28 sub-tests / 6 migrations recorded;
   scratch DB dropped afterwards, live `lims` untouched.

### Environment incidents during Phase 6 (recorded, not hidden)

- `/tmp` is a 512 MB tmpfs and MariaDB `tmpdir` is `/tmp`. On 2026-11-29
  ~08:31–08:33 it filled to 100% (largely `/tmp/flutter.tar.xz`, 448→505
  MB — the parallel mobile worker's Flutter SDK download, plus stale pip
  temp dirs). MariaDB queries needing temp files then failed with
  `ER_DISK_FULL` (e.g. `listCases` 500s, which first looked like a
  SQL-injection failure). Freed ~58 MB by deleting two stale pip temp dirs,
  then moved (not deleted) the mobile worker's tarball to
  `~/workspace/pathcare/flutter.tar.xz` (528,769,024 bytes) — the mobile
  worker's own download loop later restarted and downloads to
  `~/flutter.tar.xz`. The moved copy is a duplicate of a partial download;
  tell the coordinator so the mobile worker knows where it is. Do not
  delete it without asking.
- API died once ~08:34 with no crash trace in the truncated log
  (`/tmp/lims-api.log` was only 48 lines / 4096 bytes, itself unable to
  grow while /tmp was full); restarted fine. Recorded as unexplained.
- The VM rebuild wiped `/tmp` entirely: `/tmp/verify-phase1.mjs`,
  `/tmp/verify-phase2.mjs`, `/tmp/verify-phase3.mjs`,
  `/tmp/verify-phase5.mjs`, `/tmp/verify-phase6.mjs` and all phase logs
  are gone. The P6 results survive in `phase6-evidence/run7.log`; the
  scripts would need to be rewritten for a re-run.

## 10. Mobile app — verified where possible

The mobile worker delivered during Phase 6. `mobile-app/` is a real Flutter
project (login, dashboard, search, case detail, booking, results,
worklist/critical — all live API calls, per its README).

- `flutter analyze` — **No issues found!**
- `flutter test` — **18 passed, 0 failed** (billing maths pinned to the
  web-verified numbers 900/90/810/810/0 and 900/0/900/400/500; API client
  mocked tests; login widget tests).
- Endpoint cross-check: every endpoint the app calls
  (`/api/v3/Auth/login`, `env-url`, `/api/v2/me`, `dashboard/summary`,
  `agents/status`, `search/quick`, `cases`, `cases/:id`, `pay-dues`,
  `verify`, `lookups`, `tests/search`, `results`,
  `case-tests/:id/parameters`, `case-tests/:id/results`, `worklist`,
  `critical`) was exercised **live** against this API in the P6/smoke runs.
- **Not verified:** running the app UI itself (no emulator / phone /
  browser available to this agent). Recorded as an open item (§11).

## 11. Open items (not done — for the parent/coordinator)

1. **Browser click-through (required, no live browser in this
   environment):** in a real browser, click through login, dashboard,
   booking, search, results, Pay Dues, slip preview, all admin screens
   (§3.13–§3.25), and the Phase 5 screens (Expenses, Inventory, Support,
   LIS, Phlebotomy, Backup). API + DB verification is done; the visual
   pass is not. Also recorded in the README.
2. **Mobile app visual run:** run the Flutter app on a phone/emulator and
   click through login, dashboard, search, booking, results view.
3. **WhatsApp Business credentials** from Azan (phone number ID + API
   token) — needed before any real WhatsApp send; never invent them.
4. **Known limitations (documented, not bugs):**
   - Seed catalog is 127 tests, not the vendor's 992.
   - Case IDs are `YYYYMMDD` + 2-digit sequence — they overflow to 3
     digits after 99 cases/day in one database (observed `20261129100`).
   - Editing a case deletes and re-inserts its `case_tests` as PENDING
     (results of removed tests are deleted by cascade).
   - MRN / case_id are per-database counters — see the key-collision rule
     in `docs/DEPLOYMENT.md` §6; re-key a local record to sync it after a
     collision.
   - Outbox marking is imprecise when one record has two outbox rows
     (both get the first row's outcome) — see §6 fix 4.
5. **Phase 1 re-run 3 "failures" (fresh-DB assumptions on the live DB,
   not app bugs):** TP2 MRN expected 4055935, live MRN was 4055948; Search
   expected 2 cases, live total was 64; Critical expected empty, 1 row
   remained (Phase 5 regression's Creatinine 2.2 HIGH, case 2026112921,
   "P5 Regress Patient", verified in the DB).

## 12. Post-verification DB reset by the parallel mobile worker (08:47:54)

**What happened:** after all Phase 6 verification passed, the live `lims`
database was reset to the pre-rebuild backup state by the parallel mobile
worker. Evidence: `information_schema.TABLES` shows `patients`, `cases`,
`sync_log` and `sync_outbox` in `lims` were all re-created at
**2026-11-29 08:47:54**; the current DB holds exactly the `backup-p6.sql`
state (54 cases, 14 patients, latest case 08:34:45, `sync_log` only the 5
pre-rebuild rows). The mobile worker's own probe (process started 08:48,
`~/mob-token.txt`) reads "MOB case 2026112943" and "WBC param **after
restore**" — it restored the DB to verify its own data after the restore.

**What was wiped (all clearly-labelled test data, no real lab data):** the
P6R smoke bookings (2026112955/2026112956), the clean-sync cloud case
20261129100 (P6 Offline Three), and the collision-test `sync_log` rows.
The P6R data survives in `phase6-evidence/backup-post-rebuild.sql`
(taken 08:41:03, contains "P6R Patient One"); the clean-sync case does
not (it synced at 08:45:32, after that backup). The MOB test data is
intact — it predates the backup. The collision repair is intact in the
current state (patient 2 = Phase3 Patient, case 1 = READY 900/900).

**What this means:** every verification result in this checklist still
stands — each check passed when run, with artifacts (run logs, PDFs,
backups, outbox `synced_at` timestamps) preserved in
`phase6-evidence/`. But the live DB no longer contains the P6/P6R
verification data. **Do not re-run the smoke/sync scripts blindly to
"put it back"** — the mobile worker is actively using the shared DB.
Coordinator decision needed: either leave the DB at the clean backup
state (recommended — the verification evidence is filed), or restore
`phase6-evidence/backup-post-rebuild.sql` to bring the P6R smoke data
back (it does not include the 08:45 clean-sync case; re-run the offline
sync for that). Either way, parallel workers sharing one live DB need a
restore protocol — a restore by one worker silently wipes the other's
verification data.

## 13. Deliverables (Phase 6)

- `docs/DEPLOYMENT.md` — env vars, MySQL setup, running API + frontend
  in production, reverse-proxy notes, systemd/PM2 example, agent install,
  offline-mode setup, VM-rebuild recovery steps.
- `docs/BACKUP.md` — scheduled mysqldump, in-app Backup/Restore screen,
  restore procedure, what is NOT backed up (`uploads/`, `.env` files,
  agent job files, offline outbox).
- `docs/PHASE6-CHECKLIST.md` — this file.
- `scripts/reset-db.sh` — fresh DB from migrations + seed, with a confirm
  prompt (tested end-to-end; grants the app user on the target DB).
- `web/backend/migrations/006_phase6.sql` — composite indexes.
- Code fixes: `web/backend/src/routes/sync.js` (key-collision guards),
  `web/backend/src/routes/clinical.js` (case-edit response),
  `offline-pc-app/offline/sync.js` (entity allowlist, `patient_mrn`,
  positional result matching).
- README updated: Phase 6 entry, browser click-through open item,
  128-vs-992 catalog fact, mobile-app status, sync key-collision fix,
  case_id 100/day overflow note.
- Evidence: `~/workspace/pathcare/phase6-evidence/` (run logs, smoke +
  collision scripts, PDFs, backups, start/stop scripts — logs moved
  there, not `/tmp`, so they survive a VM rebuild).
- Left running: API `:4000` and frontend `:4173`. Stopped at the end of
  Phase 6: local API `:4001`, WhatsApp agent `:3001`, Printing agent
  `:59160` (test servers only).

## §13. Coordinator addendum 2026-11-29 — strict READY rule (after Phase 6)

Found during final review (mobile worker observation: one WBC value flipped
a CBC case to READY). Root cause: the "resulted" test for a Collection test
was `EXISTS (any result row)` in three places (`clinical.js`
refreshCaseStatus + isAwaitingVerification, `phase5.js` LIS import). Fixed:
one shared `COLLECTION_RESULTED` SQL fragment (every sub-test has a result
row; `clinical.js`, exported to `phase5.js` and `sync.js`). The seeded CBC
has 28 sub-tests, so the §3.5 "21 values → READY" assertions in Phases 1/2/6
are superseded — 21 values now correctly leave the case PENDING.
Second fix in the same pass: `POST /api/v2/sync/push` never recomputed case
status after applying results, so offline-entered results stayed PENDING on
the cloud; it now calls `refreshCaseStatus` after every applied
`case_results` row.
Verification: `~/workspace/pathcare/verify-ready-fix.mjs` — 30/30 (manual,
single-pattern, LIS, sync-push, skip-OFF verify paths; skip setting
restored). Regression: smoke `phase6-evidence/smoke-post-rebuild.mjs` 20/20
(updated to fill all 28 CBC parameters), sync collision test 8/8.
