# LabPro Unified Local Agent

Single Windows tray app combining:
- **Printing Agent** (`127.0.0.1:59160`) — A4 & 80mm thermal slips + barcodes
- **Offline API** (`127.0.0.1:4001`) — automatic failover when internet goes down
- **Auto Two-Way Sync** — pushes `sync_outbox` and pulls cloud updates every 30s

## Quick Start
```powershell
cd offline-pc-app/labpro-agent
npm install
copy .env.example .env   # set OFFLINE_PC_CODE=A / B and local DB credentials
npm start
```

## Build Windows Installer (`.exe`)
```powershell
npm run build:exe
```
Output: `dist/LabPro Agent Setup 1.0.0.exe`
