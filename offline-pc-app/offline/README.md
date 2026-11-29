# TayyahLab Pro — Offline Mode (own design)

The vendor's Offline Agent never worked in the demo (dashboard card stuck
"Offline", no installer, no settings), so this is our own design matching
the same behaviour: the lab PC runs the SAME stack locally and syncs to
the cloud when internet returns.

## How it works

- **Local mode:** local MariaDB/MySQL (`lims_local`) + the backend API +
  the built frontend, all on localhost — no internet needed. All lab work
  (booking, results, printing via the two agents) works offline.
- **Sync engine (outbox pattern):** database triggers (migration
  `004_phase4`) record every local write in `sync_outbox` (entity,
  entity_id, operation, payload, created_at, synced_at). When internet
  returns, `sync.js` pushes unsynced records in order to the cloud API
  (`POST /api/v2/sync/push`) and pulls server changes down
  (`GET /api/v2/sync/pull?since=<timestamp>`).

## Conflict rule (documented)

- Lab-local case/patient records sync **up**: the server upserts them by
  natural key (patients by MRN, cases by case_id) and returns the
  local-id → server-id mapping. Push is idempotent — re-sending the same
  records upserts the same rows.
- Reference data (tests, prices, panels, collection points, consultants,
  lab settings) syncs **down** from the server and is read-only locally
  while offline.
- If the same record changed on **both** sides, the **server wins** and
  the conflict is written to `sync_log` (on both sides) for the lab to
  review. Nothing is silently overwritten on the lab side without a log
  row.

## Run

```bash
# 1. First time on the lab PC: create + seed the local database
./setup-local-db.sh

# 2. Start local mode (backend :4001, frontend :4174)
./start-offline.sh

# 3. When internet is back: push local work up, pull reference data down
CLOUD_API_URL=http://<cloud-host>:4000 SYNC_USER="demo demo" SYNC_PASSWORD=... ./sync-now.sh
```

Sync credentials come from the environment only (see `.env.example`) —
never commit them. The sync login is an ordinary operator account; it
needs Reception/Search/Result Entry permission.

## Server endpoints (web/backend/src/routes/sync.js)

- `POST /api/v2/sync/push` — JWT auth. Body
  `{records:[{entity, entity_id, operation, payload}]}` (payload is the
  full row snapshot). Response `{results, idMap}` with per-record status
  (`applied` / `conflict-server-wins` / `error`).
- `GET /api/v2/sync/pull?since=<ISO>` — JWT auth. Returns the full
  reference lists + `serverTime` + recent push conflicts.

## Files

- `sync.js` — the sync engine (run it with `npm run sync` or
  `./sync-now.sh`).
- `setup-local-db.sh` — creates `lims_local`, runs migrations + seed.
- `start-offline.sh` — starts the local backend + frontend.
- `sync-now.sh` — one-command sync (installs deps first if needed).
