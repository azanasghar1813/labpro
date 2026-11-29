#!/bin/bash
# Push local (offline) work to the cloud and pull reference data down.
# Run when internet is back. Credentials come from the environment:
#   CLOUD_API_URL=http://<cloud-host>:4000 SYNC_USER="demo demo" SYNC_PASSWORD=... ./sync-now.sh
set -e
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi
node sync.js
