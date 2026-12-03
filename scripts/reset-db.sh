#!/bin/bash
# reset-db.sh — Rebuild the TayyahLab Pro database from scratch.
#
# Drops the database named in web/backend/.env (DB_NAME, default `lims`),
# recreates it, runs ALL migrations in order, and seeds the reference data.
# This is for a fresh install / a clean test environment. It DESTROYS all
# patients, cases, results, payments and settings in that database.
#
# Usage:
#   ./scripts/reset-db.sh            # prompts for confirmation, then resets
#   ./scripts/reset-db.sh --yes      # skip the prompt (scripts/CI only)
#
# Prerequisites:
#   - MariaDB/MySQL running locally, with a root (or CREATE-privileged)
#     account accessible as `mysql -u root` (no password on the dev VM;
#     set MYSQL_PWD or edit MYSQL_ROOT below otherwise).
#   - web/backend/.env exists (DB_USER / DB_PASSWORD / DB_NAME).
#     The app user (lims_app) must already exist — create it once with:
#       mysql -u root -e "CREATE USER 'lims_app'@'localhost' IDENTIFIED BY '<password>';"
#       mysql -u root -e "GRANT ALL PRIVILEGES ON lims.* TO 'lims_app'@'localhost'; FLUSH PRIVILEGES;"
#     (On a fresh MariaDB there are no users or databases — see
#     docs/DEPLOYMENT.md §1. This script creates the database, not the user.)
set -euo pipefail
cd "$(dirname "$0")/.."

BACKEND_DIR="web/backend"
ENV_FILE="$BACKEND_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: $ENV_FILE not found. Copy $BACKEND_DIR/.env.example to .env first." >&2
  exit 1
fi

# Read DB_NAME from .env (default lims); strip quotes/spaces.
DB_NAME=$(grep -E '^DB_NAME=' "$ENV_FILE" | cut -d= -f2- | tr -d ' "' || true)
DB_NAME="${DB_NAME:-lims}"
# The app user (lims_app) is normally granted only on `lims.*`; a fresh
# database name needs its own grant, done here via the root account.
DB_USER=$(grep -E '^DB_USER=' "$ENV_FILE" | cut -d= -f2- | tr -d ' "' || true)
DB_USER="${DB_USER:-lims_app}"
MYSQL_ROOT="${MYSQL_ROOT:-mysql -u root}"

if [ "${1:-}" != "--yes" ]; then
  echo "This will DROP database '$DB_NAME' and rebuild it from migrations + seed."
  echo "ALL data in '$DB_NAME' (patients, cases, results, payments, settings) will be LOST."
  read -r -p "Type the database name to confirm: " CONFIRM
  if [ "$CONFIRM" != "$DB_NAME" ]; then
    echo "Aborted (typed '$CONFIRM', expected '$DB_NAME'). Nothing was changed."
    exit 1
  fi
fi

echo "Dropping and recreating database '$DB_NAME'..."
$MYSQL_ROOT -e "DROP DATABASE IF EXISTS \`$DB_NAME\`;"
$MYSQL_ROOT -e "CREATE DATABASE \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
$MYSQL_ROOT -e "GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost'; FLUSH PRIVILEGES;"

echo "Running migrations..."
(cd "$BACKEND_DIR" && npm run migrate)

echo "Seeding reference data..."
(cd "$BACKEND_DIR" && npm run seed)

echo "Done. Database '$DB_NAME' is a fresh install (migrations + seed)."
echo "Verify: curl http://localhost:4000/health — then start the API (npm start)"
echo "and sign in with the demo login (demo demo / demo123) and change the password."
