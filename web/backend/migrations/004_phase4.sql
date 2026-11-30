-- Phase 4 — desktop agents + offline sync.
-- 1) Lab Setting flag thermalSlip (§4.3): 1 = print slips on a thermal
--    (80 mm receipt) printer, 0 = A4 laser. printLabCopy already exists
--    per case (cases.print_lab_copy); there is no lab-level copy of it.
ALTER TABLE labs ADD COLUMN IF NOT EXISTS thermal_slip TINYINT(1) NOT NULL DEFAULT 0;

-- 2) Sync outbox (offline mode, outbox pattern). Every local write is
--    recorded here by the triggers below; the sync engine pushes unsynced
--    rows in order to the cloud API and marks them synced_at.
--    payload is the trigger's snapshot of the changed row's key fields;
--    the sync engine re-reads the full row at push time.
CREATE TABLE IF NOT EXISTS sync_outbox (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  entity VARCHAR(50) NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  operation ENUM('INSERT','UPDATE','DELETE') NOT NULL,
  payload JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  synced_at TIMESTAMP NULL,
  sync_error TEXT NULL,
  attempts INT NOT NULL DEFAULT 0,
  INDEX idx_outbox_pending (synced_at, created_at),
  INDEX idx_outbox_entity (entity, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3) Sync log — one row per applied / conflicted / failed sync record,
--    so the lab can review what happened (including server-wins
--    conflicts). Written by the cloud API on push and by the sync engine
--    on pull.
CREATE TABLE IF NOT EXISTS sync_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  direction ENUM('push','pull') NOT NULL,
  entity VARCHAR(50) NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  status VARCHAR(50) NOT NULL,
  message TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sync_log_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4) Outbox writes are handled at the application level (web/backend/src/outbox.js)
--    so this migration works on TiDB Cloud (which does not support triggers).
