# TayyahLab Pro — Mobile App (Flutter + Dart)

Mobile LIMS app for **Tayyah Medical Store**, built on the **same backend
API** as the web app (`../web/backend`, Node.js + Express + MySQL).
Production app, not a demo. Original implementation; no vendor code or
assets.

## What it does

| Screen | What works (all live API calls) |
|---|---|
| Login | JWT auth — POST `/api/v3/Auth/login` with all 5 login types (Lab, Reference, Panel, Patient, Support). Token stored in secure storage. Wrong password shows the server's message. API base URL editable on the login screen and saved on the device. |
| Dashboard | Counters from GET `/api/v2/dashboard/summary` (today's patients/samples, completed, pending, total served) + WhatsApp and Printing agent status from GET `/api/v2/agents/status` — honest states: an agent that is not running shows "Not installed", never a fake "connected". Pull to refresh. Quick links to Worklist and Critical Results. |
| Search | Free-text search by name, phone, MRN or case ID (GET `/api/v2/search/quick`) with status filter chips; tap a row to open the case. |
| Case Detail | Patient, tests, billing (GET `/api/v2/cases/:id`). Real actions: **Pay Dues** (POST `/cases/:id/pay-dues`, overpayment rejected by the server), **Verify** (POST `/cases/:id/verify`, permission-gated), tap a test to view/enter its results. |
| New Booking | Full form (patient, age/gender, contact, referral, collection point / panel / consultant from GET `/api/v2/lookups`), live test search with packages (GET `/api/v2/tests/search`), live billing preview (Total / Discount / Net / Paid / Balance — same formulas as the server), creates a real case via POST `/api/v2/cases` and shows the real case ID + MRN. |
| Results | Case list by status (GET `/api/v2/results`); per-test parameters with saved values, flags and reference ranges (GET `/api/v2/case-tests/:id/parameters`); result entry (POST `/api/v2/case-tests/:id/results`) for Collection (per-parameter) and Single (one value) tests. Flags and case status are computed server-side. |
| Worklist / Critical | Live lists from GET `/api/v2/worklist` (derived Pending / Verification / Ready / Printed) and GET `/api/v2/critical` (flagged results). |

Every button does something real. Every failed request shows a plain
message with a Retry button — never a blank screen or a crash. Offline
(no server reachable) shows "Cannot reach the server at …" instead of
crashing.

## Configuration

The API base URL lives in one place: `lib/config.dart`
(`ApiConfig.configuredBaseUrl`, default `http://localhost:4000`).

- Run flag (no code change):
  `flutter run --dart-define=API_BASE_URL=https://api.example.com`
- Or in the app: edit "API Base URL" on the login screen — it is saved
  on the device and reused next time.

The data API base (`…/api/v2/`) is discovered at runtime from
`GET {base}/api/v3/Auth/env-url`, exactly like the web app.

**Android emulator note:** the emulator cannot reach the host's
`localhost`; use `http://10.0.2.2:4000` as the API base URL there.
A physical phone on the same Wi-Fi needs the machine's LAN IP instead.

## Run

```sh
flutter pub get
flutter run                 # phone / emulator
flutter run -d chrome       # web preview (uses the same API)
```

Demo logins (demo-only credentials, same as the web app):

- Lab Admin: `demo demo` / `demo123` (all 25 permissions)
- Reception: `demo1122` / `demo123` (Dashboard, Reception, Search,
  WorkList, Password)

## Verify

```sh
flutter analyze            # must be clean
flutter test               # billing maths + API client (mocked) + login widget
flutter build web --release  # full-app compile check (also proves the app builds)
flutter build apk --debug  # needs a normal Android SDK + network; BLOCKED in
                           # this sandbox (its TCP gatekeeper intercepts the
                           # Gradle daemon's localhost socket — see VERIFICATION.md)
```

Billing tests pin the mobile preview to the web app's verified numbers:
CBC 900, 10% discount, paid 810 → 900 / 90 / 810 / 810 / 0; and
900 / 0 / 900 / 400 / 500.

## Project layout

```text
lib/
  main.dart            entry point + startup session restore
  config.dart          API base URL + branding + login types + payment modes
  api_client.dart      HTTP client, JWT in secure storage, all endpoints
  billing.dart         billing maths + phone validation (mirrors the server)
  models.dart          JSON models (money arrives as strings — parsed leniently)
  widgets/common.dart  status/flag chips, loading/error/empty states
  screens/
    login_screen.dart      login + API base URL
    home_screen.dart       bottom navigation (permission-aware tabs)
    dashboard_screen.dart  counters + agent status + quick links
    search_screen.dart     free-text search + status filter
    case_detail_screen.dart patient/tests/billing + Pay Dues + Verify
    booking_screen.dart    full booking form + live billing
    results_screen.dart    results list + result view/entry
    worklist_screen.dart   worklist + critical results lists
test/
  billing_test.dart        billing maths (web-verified numbers)
  api_client_test.dart     login, summary, agents, 401, case/results shapes
  login_widget_test.dart   login screen rendering + validation
```

## Permissions

Tabs and actions follow the logged-in operator's permission list
(`Reception` for booking, `Result Entry` for results, `Verification`
for Verify, `Search` for case detail). A 403 from the server is shown
with a plain message.
