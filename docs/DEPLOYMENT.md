# TayyahLab Pro — Deployment Runbook

How to install TayyahLab Pro on a fresh machine (cloud server or the lab's
own PC), run it in production, and install the desktop agents. This is the
Phase 6 deployment runbook; the fresh-install path in §1 was proven on
2026-11-29 by dropping the database and rebuilding it from migrations +
seed, then logging in, booking, entering results and downloading a slip PDF
(see `docs/PHASE6-CHECKLIST.md`).

## 0. What you need

- **Server (or lab PC):** Linux (Ubuntu 24.04 in this guide), Node.js ≥ 20,
  MariaDB 10.11 (or MySQL 8), ~1 GB free disk for the app + database.
- **Lab PC (Windows) for the desktop agents:** the two Electron agents in
  `offline-pc-app/` (WhatsApp + Printing). They are optional: slips, reports
  and the Summary export are generated server-side and work with no agent
  installed. WhatsApp sending and physical printing need their agent.
- **Ports:** API `:4000`, web app `:4173` (or `:80`/`:443` behind a reverse
  proxy). Agents bind loopback only: WhatsApp `127.0.0.1:3001`, Printing
  `localhost:59160` (fixed port).

## 1. Fresh install (proven path)

```sh
# 1. Install the stack (Ubuntu).
sudo apt-get update
sudo apt-get install -y mariadb-server nodejs npm

# 2. Start MariaDB and create the database + app user.
sudo service mariadb start
sudo mysql -e "CREATE DATABASE lims CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
sudo mysql -e "CREATE USER 'lims_app'@'localhost' IDENTIFIED BY '<choose-a-strong-password>';"
sudo mysql -e "GRANT ALL PRIVILEGES ON lims.* TO 'lims_app'@'localhost'; FLUSH PRIVILEGES;"

# 3. Configure the backend (copy the example — never commit a real .env).
cd lims/web/backend
cp .env.example .env
# Edit .env: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME=lims,
# JWT_SECRET (generate: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"),
# PORT=4000, NODE_ENV=production,
# CORS_ORIGINS=http://<your-host>:4173 (or your public origin),
# API_PUBLIC_URL=http://<your-host>:4000/api/v2/,
# PUBLIC_APP_URL=http://<your-host>:4173  (origin printed in the slip QR link)

# 4. Install dependencies, run migrations 001–006 in order, seed.
npm install
npm run migrate   # applies web/backend/migrations/001_schema.sql … 006_phase6.sql
npm run seed      # reference data: departments, 127-test catalog, DEMO
                  # collection point/panel, Self consultant, demo operators

# 5. Install + build the frontend.
cd ../frontend
cp .env.example .env   # VITE_API_URL=http://<your-host>:4000
npm install
npm run build     # production build -> dist/ (416 KB total, 103.6 KB gzip JS)

# 6. Start both services (see §2 for systemd/PM2 so they survive reboots).
cd ../backend && npm start &
cd ../frontend && npx vite preview --port 4173 &
```

Verify: `curl http://localhost:4000/health` → `{"status":"ok","env":"production"}`;
open `http://<host>:4173/` and sign in with the demo login below, then
change the passwords (see §4).

**Demo logins (demo-only — change immediately, §4):**

| User | Password | Role |
|---|---|---|
| `demo demo` | `demo123` | Admin — all 25 permissions |
| `demo1122` | `demo123` | RECEPTION — Dashboard, Reception, Search, WorkList, Password |
| Patient (online report) | MRN e.g. `4055934` / the one-time password shown once at booking | Patient — own cases only |

## 2. Running in production

### Option A — systemd (recommended on a Linux server)

Create `/etc/systemd/system/tayyahlab-api.service`:

```ini
[Unit]
Description=TayyahLab Pro API
After=network.target mariadb.service
Requires=mariadb.service

[Service]
Type=simple
User=lims
WorkingDirectory=/opt/tayyahlab/lims/web/backend
Environment=NODE_ENV=production
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

And `/etc/systemd/system/tayyahlab-web.service` (same shape, `WorkingDirectory=…/web/frontend`,
`ExecStart=/usr/bin/npx vite preview --port 4173` — or serve `dist/` with
nginx, see below). Then:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now tayyahlab-api tayyahlab-web
sudo systemctl status tayyahlab-api tayyahlab-web
```

### Option B — PM2

```sh
npm install -g pm2
cd lims/web/backend && pm2 start src/server.js --name tayyahlab-api
cd ../frontend && pm2 start "npx vite preview --port 4173" --name tayyahlab-web
pm2 save && pm2 startup   # follow the printed command to persist across reboots
```

### Option C — nginx reverse proxy (serve the built frontend + proxy the API)

```nginx
server {
  listen 80;
  server_name lims.example.com;
  root /opt/tayyahlab/lims/web/frontend/dist;
  location / { try_files $uri $uri/ /index.html; }
  location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
  }
}
```

With this setup set `VITE_API_URL` to the public origin and rebuild the
frontend, and set `CORS_ORIGINS` to the same origin. Use HTTPS in production
(Let's Encrypt via certbot); the JWT is a Bearer token, so plain HTTP on a
public network would expose sessions.

### Logs

- API: stdout of the service (`journalctl -u tayyahlab-api -f` under
  systemd). Errors are also returned to the client as JSON
  (`{error, message}`) without stack traces or SQL text.
- The API refuses to start when MySQL is unreachable or a required env var
  is missing (see `web/backend/src/config.js`).

## 3. Environment variables (full list)

| Variable | Required | Default | Notes |
|---|---|---|---|
| `DB_HOST` / `DB_PORT` | yes | `127.0.0.1` / `3306` | MariaDB/MySQL host |
| `DB_USER` / `DB_PASSWORD` | yes | `lims_app` / — | App DB user (least privilege: only the `lims` DB) |
| `DB_NAME` | yes | `lims` | Database name (`lims_local` on the offline PC) |
| `JWT_SECRET` | yes in production | dev fallback | Long random secret; a missing secret in production is a hard failure, not a silent default |
| `JWT_EXPIRES_IN` | no | `12h` | Session lifetime |
| `PORT` | no | `4000` | API port (`4001` on the offline PC) |
| `NODE_ENV` | no | `development` | Set `production` on the server |
| `CORS_ORIGINS` | no | `http://localhost:5173,http://localhost:4173` | Comma-separated allowed frontend origins |
| `API_PUBLIC_URL` | no | `http://localhost:4000/api/v2/` | Returned by `GET /api/v3/Auth/env-url` |
| `PUBLIC_APP_URL` | no | `http://localhost:4173` | Frontend origin used in the slip/report QR ("Track Online") link |
| `VITE_API_URL` (frontend) | no | `http://localhost:4000` | Backend base URL baked into the frontend build |

## 4. First-run hardening (do this before real use)

1. **Change the demo passwords** — sign in as `demo demo`, open
   `/password`, change it; then create real operators under `/operators`
   with only the permissions each person needs (25-permission matrix) and
   disable or delete the demo accounts.
2. **Set a real `JWT_SECRET`** and `NODE_ENV=production`.
3. **Brand the lab** — `/lab-setting`: lab name, slogan, phone, address,
   logo, message templates, Skip Verification / Allow Print With Balance.
   Slips and reports read the lab name from the database at runtime.
4. **Add your own tests/prices/operators** — `/test-setting`,
   `/test-prices`, `/operators`. The seed catalog is **127 generic standard
   tests, not the vendor's 992** (the vendor list was never available to
   copy); add the lab's real test list and prices here.
5. **Backups** — set up the scheduled `mysqldump` in `docs/BACKUP.md`
   before the first real patient is booked.
6. **WhatsApp (optional)** — Meta WhatsApp Business API credentials
   (phone number ID + API token) go in the WhatsApp agent's own
   configuration, never in the web app. Until they exist the agent honestly
   reports "not configured" and `/send` fails with that message — nothing
   is ever sent through the unofficial WhatsApp Web route by default.

## 5. Desktop agents (lab PC, Windows)

Each agent is a separate Electron tray app in `offline-pc-app/` with its
own installer flow; install them on the lab PC, not on the server.

- **WhatsApp agent** (`offline-pc-app/whatsapp-agent/`): binds
  `127.0.0.1:3001` — `GET /status`, `/health`, `/version`;
  `POST /send {phone, message, mediaPath}`, `POST /render {html, isSlip}`
  (renders HTML to PDF on the Desktop under "PDF Reports" / "PDF Bills").
  Sending uses Meta's official WhatsApp Business API; the unofficial
  whatsapp-web.js provider exists but is disabled by default.
  Run: `npm install && npm start` (or the packaged installer).
- **Printing agent** (`offline-pc-app/printing-agent/`): binds
  `localhost:59160` (fixed port) — `GET /status`, `/printers`, `/jobs`;
  `POST /print {type: 'slip'|'report'|'barcode', html|pdfBase64, ...}`.
  Renders jobs to PDF files under the agent's jobs directory (and to a
  system printer when one is installed); without a printer the result is
  honestly `saved-to-file`, never a fake "printed". Self-updates from the
  manifest served by the backend (`GET /api/v2/agent-updates/printing`,
  `.../whatsapp`).
- The web dashboard polls both local URLs; an agent that is not running
  shows "Not installed" (WhatsApp) or "not installed" (Printer) — never a
  permanent "Checking…" and never a silent failure on Print/WhatsApp.

## 6. Offline mode (lab PC with no internet)

On the lab PC, run the same stack locally (see
`offline-pc-app/offline/README.md`):

```sh
cd lims/offline-pc-app/offline
./setup-local-db.sh   # creates lims_local, runs migrations + seed
./start-offline.sh    # local API :4001 (DB lims_local) + frontend :4174
# …work offline as normal…
./sync-now.sh         # when internet returns: push local work to the cloud,
                      # pull reference data down (server wins on conflict)
```

Sync rules (see `web/backend/src/routes/sync.js`): patients upsert by MRN,
cases by case_id; a push is idempotent. **Key-collision rule (Phase 6):**
MRN and case_id are per-database sequences, so an offline record can share
a key with a *different* server record — same key but a different person
(name + phone both differ) or a different patient MRN is a key collision,
not an update: the server row is kept, the push returns
`conflict-server-wins`, the collision is written to `sync_log`, and the
record's children are held (never applied to the wrong server row). Re-key
the local record (new MRN / new case_id) to sync it. Conflicts are listed
by `GET /api/v2/sync/pull` (`conflicts` array) for review.

## 7. Upgrades

1. Take a backup first (`docs/BACKUP.md`).
2. Pull/replace the code, then `cd web/backend && npm install && npm run migrate`
   (migrations are recorded in `schema_migrations` and are safe to re-run;
   new ones apply in filename order).
3. `cd ../frontend && npm install && npm run build`, restart both services.
4. Smoke-test: sign in, open the dashboard, book one patient, save one
   result, download one slip PDF.

## 8. Known limits (honest)

- Seed test catalog is **127 generic tests, not 992**. Add the lab's real list.
- Case IDs are `YYYYMMDD` + a 2-digit daily sequence: they overflow to 3
  digits after 99 cases in one day in one database (`20261129100`). The
  scheme is kept for compatibility with the original; a lab doing
  100+ cases/day should widen the sequence (see `web/backend/src/routes/clinical.js`).
- MRN and case_id are per-database counters: two databases booking the
  same day can generate the same IDs — see the key-collision rule in §6.
- The mobile app (`mobile-app/`, Flutter) uses the same API; its UI was
  verified by `flutter analyze` (clean) and `flutter test` (18 passed) and
  its endpoints were verified live against this API, but a visual
  click-through of the app screens was not done in Phase 6 (see
  `docs/PHASE6-CHECKLIST.md`).
- Browser click-through of the web UI was not done in Phase 6 (no live
  browser in the verification environment) — see the open item in
  `docs/PHASE6-CHECKLIST.md` and the README.
