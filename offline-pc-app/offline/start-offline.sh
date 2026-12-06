#!/bin/bash
# Start the lab PC in OFFLINE (local) mode: local MariaDB + backend API +
# built frontend, all on localhost — no internet needed.
#   Backend:  http://localhost:4001  (DB lims_local)
#   Frontend: http://localhost:4174  (built with VITE_API_URL=http://localhost:4001)
# All lab work (booking, results, printing) works offline. When internet
# returns, run ./sync-now.sh to push local work to the cloud.
set -e
cd "$(dirname "$0")"
LIMSDIR="$(cd ../.. && pwd)"

LOCAL_PORT="${LOCAL_PORT:-4001}"
LOCAL_FRONTEND_PORT="${LOCAL_FRONTEND_PORT:-4174}"
DB_NAME="${LOCAL_DB_NAME:-lims_local}"
DB_USER="${LOCAL_DB_USER:-lims_app}"
DB_PASS="${LOCAL_DB_PASSWORD:-lims_app_dev_pw}"

sudo service mariadb start 2>/dev/null || true
mysqladmin ping --silent || { echo "MariaDB is not running."; exit 1; }

# First run: create + seed the local database.
if ! mysql -u "${DB_USER}" -p"${DB_PASS}" -e "USE ${DB_NAME}; SHOW TABLES LIKE 'sync_outbox';" 2>/dev/null | grep -q sync_outbox; then
  echo "Local database not set up yet — running setup-local-db.sh ..."
  ./setup-local-db.sh
fi

# Build the frontend against the LOCAL api (only when dist is missing).
if [ ! -d "${LIMSDIR}/web/frontend/dist" ]; then
  echo "Building frontend for local API (http://localhost:${LOCAL_PORT}) ..."
  cd "${LIMSDIR}/web/frontend"
  if [ ! -d node_modules ]; then npm install; fi
  VITE_API_URL="http://localhost:${LOCAL_PORT}" npm run build
fi

# Backend (local DB) + frontend preview, in the background.
cd "${LIMSDIR}/web/backend"
PORT="${LOCAL_PORT}" DB_NAME="${DB_NAME}" DB_USER="${DB_USER}" DB_PASSWORD="${DB_PASS}" nohup node src/server.js > /tmp/tayyahlab-offline-backend.log 2>&1 &
echo "Local backend starting on http://localhost:${LOCAL_PORT} (log: /tmp/tayyahlab-offline-backend.log)"

cd "${LIMSDIR}/web/frontend"
nohup npx vite preview --port "${LOCAL_FRONTEND_PORT}" --host 127.0.0.1 > /tmp/tayyahlab-offline-frontend.log 2>&1 &
echo "Local frontend starting on http://localhost:${LOCAL_FRONTEND_PORT} (log: /tmp/tayyahlab-offline-frontend.log)"
sleep 3
curl -s "http://localhost:${LOCAL_PORT}/health" && echo
curl -s -o /dev/null -w "Frontend HTTP %{http_code}\n" "http://localhost:${LOCAL_FRONTEND_PORT}/"
echo "Offline mode is up. Stop it with: pkill -f 'node src/server.js' ; pkill -f 'vite preview --port ${LOCAL_FRONTEND_PORT}'"
