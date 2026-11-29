# TayyahLab Pro Mobile App — Verification Record

Verified 2026-11-29 by the mobile-app builder against the live backend
(API `http://localhost:4000`, MariaDB `lims` restored from
`~/workspace/pathcare/phase6-evidence/backup-p6.sql` after a VM reset
wiped the database server — see "Environment incidents" below).

## Static checks (Flutter 3.35.4, Dart 3.9.2, SDK installed at `~/flutter`)

- `flutter pub get` — OK, 49 dependencies resolved.
- `flutter analyze` — **No issues found!** (was 154 info items at first
  run; fixed real bugs found by the analyzer: a field/method name clash
  `_searchTests` in `booking_screen.dart`, deprecated
  `DropdownButtonFormField.value` → `initialValue`, deprecated
  `withOpacity` → `withValues`, an unused import; the rest fixed by
  `dart format` + `dart fix --apply`.)
- `flutter test` — **All 18 tests passed** (`test/billing_test.dart` 9,
  `test/api_client_test.dart` 7, `test/login_widget_test.dart` 2).
- `flutter build web --release` — **OK** (`✓ Built build/web`): the whole
  app compiles end to end.
- `flutter build apk --debug` — see "APK build" below.

## Live-API verification (curl, same endpoints the app calls)

All calls below used the real API; demo logins are demo-only credentials.

| Screen / flow | What was run | What was observed |
|---|---|---|
| Login (good) | `POST /api/v3/Auth/login` `demo demo` / `demo123`, Lab | 200, JWT (223 chars), user Admin, 25 permissions |
| Login (bad password) | same, password `wrong` | 401 `Invalid User ID or Password.` |
| Login (bad type) | `loginType: Reference` | 401 `No account of this type exists. Reference login is not available…` |
| Login (no token) | `GET /api/v2/dashboard/summary` without token | 401 `Missing auth token. Please sign in.` |
| Login (RECEPTION perms) | `demo1122` / `demo123` | 200; `GET /api/v2/results` → 403 `You do not have the "Result Entry" permission…`; dashboard 200 (app hides the Results tab for this role) |
| Dashboard | `GET /api/v2/dashboard/summary` | `totalPatientsServed 13, todayPatients 13, todaySamples 54, completedSamples 16, pendingSamples 38` (counts grow as the parallel Phase 6 worker creates cases) |
| Agent status | `GET /api/v2/agents/status` | `whatsapp {installed:false}, printing {installed:false}` — the app shows "Not installed", never a fake "connected" |
| Search (name) | `GET /api/v2/search/quick?q=MOB` | Both MOB cases returned: MOB Test One 2026112943 READY, MOB Test Two 2026112944 PENDING |
| Search (MRN) | `…/search/quick?q=4055945` | MOB Test One, case 2026112943 |
| Search (case ID) | `GET /api/v2/cases?caseId=2026112901` | 1 case: Phase3 Patient, MRN 4055935, READY, CBC 900.00 (see note below on the 4055934 reference) |
| Case detail | `GET /api/v2/cases/2026112943` | MOB Test One, PENDING→READY, total 900.00, discount 90.00, net 810.00, paid 810.00, balance 0.00, test CBC |
| Booking (good) | `POST /api/v2/cases` MOB Test One, phone 0300-7770001, CBC (id 1), discount 10%, paid 810, Cash | 201: `caseId 2026112943, mrn 4055945, total 900, discountAmount 90, net 810, paid 810, duePaid 0, balance 0` — exactly the web app's verified 900/90/810/810/0 |
| Booking (overpay) | same with paid 901, discount 0 | 400 `Paid amount cannot be more than the Net Bill.` |
| Booking (bad phone) | phone `12345` | 400 `A valid Phone number is required (e.g. 0300-0000001).` |
| Results view (Single) | `GET /api/v2/case-tests/21/parameters` | CREATININE (Serum), value `2.2`, flag `HIGH`, ref 0.6000–1.2000 mg/dL |
| Results view (Collection) | `GET /api/v2/case-tests/46/parameters` | CBC, 28 parameters (WBC 4.0–11.0 x10^3/uL, RBC 4.5–5.5, Haemoglobin 13.0–17.0, …), values null before entry |
| Result entry | `POST /api/v2/case-tests/46/results` `{results:[{subTestId:1, value:"7.5"}]}` | `Result saved successfully. caseStatus READY` (see note); re-read shows WBC `7.5`, flag `''` (in range) |
| Pay dues | `POST /api/v2/cases/2026112944/pay-dues` amount 400 Cash | `Cash updated successfully, duePaid 400, balance 500`; then 501 → 400 `Due Received (Rs 501.00) cannot be more than the outstanding Balance (Rs 500.00).` |
| Worklist | `GET /api/v2/worklist?status=Ready` | total 16 |
| Critical | `GET /api/v2/critical` | total 1: `CREATININE (Serum): 2.2 HIGH` |
| Test search | `GET /api/v2/tests/search?q=CBC` | CBC 900.00 (Collection, Haematology), CBC (Dengue) 900.00, Complete Blood Count (CBC) 900.00; packages [] |
| Lookups | `GET /api/v2/lookups` | collection points, panels, consultants returned (used by the booking form) |

## Notes / observed server behaviour (not app bugs)

- **Case 2026112901 is not "Test Patient One" in the live DB.**
  The brief's reference (Test Patient One, MRN 4055934, case 2026112901)
  comes from the Phase 1 verification run on a fresh database. In the
  live database, case 2026112901 belongs to "Phase3 Patient", MRN
  4055935, and MRN 4055934 belongs to the seeded "Demo Patient" (no
  case). The app searches by whatever the server returns, so this does
  not affect it; the verification above used the live rows.
- **Saving a single CBC parameter flips the whole case to READY.**
  The server counts a Collection-pattern test as "resulted" when ANY
  parameter row exists (`refreshCaseStatus` in `clinical.js`), so one
  WBC value moved case 2026112943 PENDING → READY even though 27 of 28
  parameters are still empty. That is the server's documented rule, not
  a mobile bug; the app displays the server-returned status.
- **CBC has 28 parameters in the live catalog**, not the 21 quoted in
  the Phase 1 notes (the seed's CBC sub-test list). The app renders
  however many the API returns.
- **Dashboard counts move** while the parallel Phase 6 worker creates
  cases (6 → 12 → 13 patients during this session). That is expected.

## APK build

- No Android SDK was on the VM. Flutter 3.35.4 installed from Google's
  official Linux tarball to `~/flutter`; OpenJDK 17 installed via apt;
  Android SDK platform-tools + platform android-35 + build-tools 35.0.0
  installed manually under `~/android-sdk` (sdkmanager itself cannot
  reach the network: its Java HTTP client fails at the sandbox egress
  proxy's CONNECT tunnel, so the packages were fetched with curl and
  unpacked by hand; licenses accepted via the standard license files).
- The Gradle wrapper then failed to download Gradle 8.12. Fixes applied
  one by one (each verified by decompiling the wrapper jar with `javap`):
  egress CA bundle imported into Java's cacerts; proxy set in
  `~/.gradle/gradle.properties` and `JAVA_OPTS` (note: `|` in
  `nonProxyHosts` breaks gradlew's `eval`, so it was dropped);
  Gradle 8.12 downloaded with curl and pre-seeded under
  `~/.gradle/wrapper/dists/gradle-8.12-all/<hash>/` — the hash is a
  **base32 MD5** (`ejduaidbjup3bmmkhw3rie4zb`), not the hex MD5, and the
  wrapper also requires a `gradle-8.12-all.zip.ok` marker file; plus
  `user.home` for Java is `/root`, not `$HOME`, so the pre-seed had to
  go in both `~/.gradle` and `/root/.gradle`; daemon memory lowered to
  `-Xmx2g` (the box has ~8 GB RAM, the default `-Xmx8G` daemon died).
- **APK build: BLOCKED by the sandbox, not by the app.** After all of
  the above the Gradle daemon starts and listens, but its client can
  never read a message from it: `IllegalArgumentException: Unexpected
  type tag 109 found` (`DaemonClientConnection.receive`). Proven cause —
  a Java raw-socket probe to a local test server returned the sandbox
  gatekeeper's plain-text message `muse: Other TCP connections is
  turned off for this assistant…` (first byte `m` = 109). The sandbox
  intercepts cross-process TCP from Java processes, so the Gradle
  daemon protocol (client JVM ↔ daemon JVM over a localhost socket)
  cannot work here; the same interception breaks Java's HTTPS proxy
  tunneling (`NoSuchElementException` in `doTunneling`). A Python
  same-process loopback test passes, so this is specific to
  cross-process/Java traffic in this VM.
- What unblocks it: run `flutter build apk --debug` on a machine (or
  VM) without this TCP interception — no app change is needed. The
  release web build (`✓ Built build/web`) already proves the whole app
  compiles; `flutter analyze` is clean and all 18 tests pass.

## Environment incidents (restored, nothing lost)

1. `/tmp` is a 512 MB tmpfs. The first Flutter download filled it,
   which broke MariaDB temp tables (`ER_DISK_FULL`) and killed the API
   server. Fixed by moving the download to `~/` (home disk, 136 GB
   free) and restarting the API.
2. The VM was replaced mid-session (~08:36): MariaDB binaries and
   `/var/lib/mysql` were gone, the API/frontend processes were dead.
   Restored: `apt-get install --reinstall mariadb-server`, started
   `mysqld_safe`, recreated the `lims` database + `lims_app` user from
   `.env`, restored `phase6-evidence/backup-p6.sql` (54 cases, 14
   patients — including both MOB cases and the Phase 6 worker's cases
   up to the 08:34 dump), restarted the API (:4000) and the frontend
   preview (:4173), and re-ran the whole live verification table above
   against the restored database. All green.
