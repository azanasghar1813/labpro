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

-- 4) Triggers: one AFTER INSERT + one AFTER UPDATE per synced entity.
--    Single-statement trigger bodies (no BEGIN/END) so they apply cleanly
--    through the normal migration runner. DELETEs are not synced (cases
--    are cancelled, never hard-deleted, in this app).
DROP TRIGGER IF EXISTS trg_patients_outbox_ins;
CREATE TRIGGER trg_patients_outbox_ins AFTER INSERT ON patients FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('patients', NEW.id, 'INSERT', JSON_OBJECT('mrn', NEW.mrn, 'full_name', NEW.full_name, 'phone', NEW.phone));
DROP TRIGGER IF EXISTS trg_patients_outbox_upd;
CREATE TRIGGER trg_patients_outbox_upd AFTER UPDATE ON patients FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('patients', NEW.id, 'UPDATE', JSON_OBJECT('mrn', NEW.mrn, 'full_name', NEW.full_name, 'phone', NEW.phone));
DROP TRIGGER IF EXISTS trg_cases_outbox_ins;
CREATE TRIGGER trg_cases_outbox_ins AFTER INSERT ON cases FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('cases', NEW.id, 'INSERT', JSON_OBJECT('case_id', NEW.case_id, 'patient_id', NEW.patient_id, 'status', NEW.status, 'total', NEW.total, 'net', NEW.net, 'balance', NEW.balance));
DROP TRIGGER IF EXISTS trg_cases_outbox_upd;
CREATE TRIGGER trg_cases_outbox_upd AFTER UPDATE ON cases FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('cases', NEW.id, 'UPDATE', JSON_OBJECT('case_id', NEW.case_id, 'patient_id', NEW.patient_id, 'status', NEW.status, 'total', NEW.total, 'net', NEW.net, 'balance', NEW.balance));
DROP TRIGGER IF EXISTS trg_case_tests_outbox_ins;
CREATE TRIGGER trg_case_tests_outbox_ins AFTER INSERT ON case_tests FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('case_tests', NEW.id, 'INSERT', JSON_OBJECT('case_id', NEW.case_id, 'test_id', NEW.test_id, 'status', NEW.status));
DROP TRIGGER IF EXISTS trg_case_tests_outbox_upd;
CREATE TRIGGER trg_case_tests_outbox_upd AFTER UPDATE ON case_tests FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('case_tests', NEW.id, 'UPDATE', JSON_OBJECT('case_id', NEW.case_id, 'test_id', NEW.test_id, 'status', NEW.status));
DROP TRIGGER IF EXISTS trg_case_results_outbox_ins;
CREATE TRIGGER trg_case_results_outbox_ins AFTER INSERT ON case_results FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('case_results', NEW.id, 'INSERT', JSON_OBJECT('case_test_id', NEW.case_test_id, 'sub_test_id', NEW.sub_test_id, 'result_value', NEW.result_value));
DROP TRIGGER IF EXISTS trg_case_results_outbox_upd;
CREATE TRIGGER trg_case_results_outbox_upd AFTER UPDATE ON case_results FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('case_results', NEW.id, 'UPDATE', JSON_OBJECT('case_test_id', NEW.case_test_id, 'sub_test_id', NEW.sub_test_id, 'result_value', NEW.result_value));
DROP TRIGGER IF EXISTS trg_case_payments_outbox_ins;
CREATE TRIGGER trg_case_payments_outbox_ins AFTER INSERT ON case_payments FOR EACH ROW
  INSERT INTO sync_outbox (entity, entity_id, operation, payload)
  VALUES ('case_payments', NEW.id, 'INSERT', JSON_OBJECT('case_id', NEW.case_id, 'payment_mode', NEW.payment_mode, 'amount', NEW.amount));
