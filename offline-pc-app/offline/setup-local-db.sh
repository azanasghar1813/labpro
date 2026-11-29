#!/bin/bash
# Set up the LOCAL (offline) database for the lab PC.
# Creates lims_local, grants the app user, runs migrations + seed.
# Safe to re-run (migrations and seed are idempotent).
set -e
cd "$(dirname "$0")"
LIMSDIR="$(cd ../.. && pwd)"

DB_NAME="${LOCAL_DB_NAME:-lims_local}"
DB_USER="${LOCAL_DB_USER:-lims_app}"
DB_PASS="${LOCAL_DB_PASSWORD:-lims_app_dev_pw}"

sudo mysql -e "CREATE DATABASE IF NOT EXISTS ${DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
sudo mysql -e "CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';"
sudo mysql -e "GRANT ALL PRIVILEGES ON ${DB_NAME}.* TO '${DB_USER}'@'localhost'; FLUSH PRIVILEGES;"

cd "${LIMSDIR}/web/backend"
DB_NAME="${DB_NAME}" DB_USER="${DB_USER}" DB_PASSWORD="${DB_PASS}" npm run migrate
DB_NAME="${DB_NAME}" DB_USER="${DB_USER}" DB_PASSWORD="${DB_PASS}" npm run seed
echo "Local database ${DB_NAME} is ready."
