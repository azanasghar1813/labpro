-- Phase 5 — Polish.
-- Vendors (real entity behind Expenses — the original's Add Expense could
-- never save because its vendor list was empty and unmanageable), expense
-- categories, inventory low-stock thresholds, ticket replies, analysers
-- (LIS), refunds, audit log, notification (SMS/email) settings, the
-- per-lab Phlebotomy toggle, and sample-collection audit fields on cases.
-- All tables are lab-scoped; money is DECIMAL, never FLOAT.

-- Vendors: suppliers an expense is paid to. expenses.vendor_id points
-- here; expenses.vendor (the old free-text column) is kept in sync with
-- the vendor name so older reports keep working.
CREATE TABLE IF NOT EXISTS vendors (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(255) NOT NULL,
  contact VARCHAR(50) NULL,
  address TEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_vendor_name_lab (lab_id, name),
  CONSTRAINT fk_vendor_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS vendor_id BIGINT UNSIGNED NULL AFTER lab_id;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS category VARCHAR(100) NULL AFTER purpose;
ALTER TABLE expenses ADD CONSTRAINT fk_expense_vendor
  FOREIGN KEY (vendor_id) REFERENCES vendors (id) ON DELETE SET NULL;

-- Inventory: a low-stock threshold per item (warn when balance <= it) and
-- the running balance after each transaction.
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS low_stock_threshold INT NOT NULL DEFAULT 10 AFTER quantity;
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS balance_after INT NULL AFTER quantity;

-- Support tickets: a reply thread (the original kept a single reply field;
-- ticket_replies holds every reply, support_tickets.reply keeps the latest
-- for backwards compatibility).
CREATE TABLE IF NOT EXISTS ticket_replies (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id BIGINT UNSIGNED NOT NULL,
  reply TEXT NOT NULL,
  replied_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ticket_reply_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets (id) ON DELETE CASCADE,
  CONSTRAINT fk_ticket_reply_operator FOREIGN KEY (replied_by) REFERENCES operators (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- LIS analysers: instruments that send results into the lab. connection_type
-- 'CSV File' imports a result file; 'TCP Socket' is probed with a real
-- socket connect; 'Serial' is recorded but not connectable from this server.
CREATE TABLE IF NOT EXISTS analysers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(255) NOT NULL,
  model VARCHAR(255) NULL,
  connection_type ENUM('CSV File','TCP Socket','Serial') NOT NULL DEFAULT 'CSV File',
  host VARCHAR(255) NULL,
  port INT NULL,
  file_path VARCHAR(500) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_analyser_name_lab (lab_id, name),
  CONSTRAINT fk_analyser_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS analyser_imports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  analyser_id BIGINT UNSIGNED NULL,
  lab_id BIGINT UNSIGNED NOT NULL,
  filename VARCHAR(255) NULL,
  rows_total INT NOT NULL DEFAULT 0,
  rows_imported INT NOT NULL DEFAULT 0,
  rows_failed INT NOT NULL DEFAULT 0,
  imported_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_analyser_import_analyser FOREIGN KEY (analyser_id) REFERENCES analysers (id) ON DELETE SET NULL,
  CONSTRAINT fk_analyser_import_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Refunds: money returned to a patient for a case. paid/due_paid/balance
-- on the case are updated by the refund endpoint; this table is the audit
-- trail (and the Workload tab's Refund column is derived from it).
CREATE TABLE IF NOT EXISTS case_refunds (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  case_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_mode ENUM('Cash','Bank','JazzCash','Easypaisa','Bank Account','Card','Cheque','Online') NOT NULL DEFAULT 'Cash',
  reason VARCHAR(255) NULL,
  refunded_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_refund_case FOREIGN KEY (case_id) REFERENCES cases (id) ON DELETE CASCADE,
  CONSTRAINT fk_refund_operator FOREIGN KEY (refunded_by) REFERENCES operators (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Audit log: who did what to which record (refunds, backup/restore,
-- lab-data deletion, vendor/item deletions).
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  operator_id BIGINT UNSIGNED NULL,
  action VARCHAR(100) NOT NULL,
  entity VARCHAR(100) NULL,
  entity_id BIGINT UNSIGNED NULL,
  details TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_lab_created (lab_id, created_at),
  CONSTRAINT fk_audit_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Notification (SMS/email) settings: one row per lab. Credentials are
-- stored ONLY when the lab enters them; they are never returned by the API
-- and a test-send honestly reports "not configured" until they exist.
CREATE TABLE IF NOT EXISTS notification_settings (
  lab_id BIGINT UNSIGNED PRIMARY KEY,
  sms_enabled TINYINT(1) NOT NULL DEFAULT 0,
  sms_provider VARCHAR(50) NOT NULL DEFAULT 'None',
  sms_sender_id VARCHAR(100) NULL,
  sms_api_key VARCHAR(500) NULL,
  sms_api_secret VARCHAR(500) NULL,
  sms_welcome_template TEXT NULL,
  sms_report_ready_template TEXT NULL,
  email_enabled TINYINT(1) NOT NULL DEFAULT 0,
  email_provider VARCHAR(50) NOT NULL DEFAULT 'None',
  smtp_host VARCHAR(255) NULL,
  smtp_port INT NULL,
  smtp_username VARCHAR(255) NULL,
  smtp_password VARCHAR(500) NULL,
  email_from VARCHAR(255) NULL,
  email_welcome_template TEXT NULL,
  email_report_ready_template TEXT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Phlebotomy toggle (PDF §3.4/§3.15: Lab Setting has "Enable Phlebotomy",
-- OFF in the demo). When ON, booking exposes the home-collection fields
-- and uncollected home samples appear on the Phlebotomy screen.
ALTER TABLE labs ADD COLUMN IF NOT EXISTS enable_phlebotomy TINYINT(1) NOT NULL DEFAULT 0;

-- Sample-collection audit on cases (filled by the Phlebotomy screen).
ALTER TABLE cases ADD COLUMN IF NOT EXISTS collected_by BIGINT UNSIGNED NULL AFTER home_sample_address;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS collected_at DATETIME NULL AFTER collected_by;
ALTER TABLE cases ADD CONSTRAINT fk_case_collected_by
  FOREIGN KEY (collected_by) REFERENCES operators (id) ON DELETE SET NULL;

-- Seed one vendor + one inventory item so the Expenses/Inventory screens
-- are usable immediately (the original shipped an empty vendor list, which
-- is exactly why Add Expense could never save).
INSERT INTO vendors (lab_id, name, contact, address)
SELECT id, 'General Supplier', '0300-0000000', 'Main Bazaar'
FROM labs WHERE NOT EXISTS (SELECT 1 FROM vendors WHERE lab_id = labs.id AND name = 'General Supplier');

INSERT INTO inventory_items (lab_id, name, company, quantity, balance, low_stock_threshold, expire_date, last_received, status)
SELECT id, 'Hepatitis Profile Kit', 'Demo Diagnostics', 80, 80, 10, DATE_ADD(CURDATE(), INTERVAL 180 DAY), CURDATE(), 'In Stock'
FROM labs WHERE NOT EXISTS (SELECT 1 FROM inventory_items WHERE lab_id = labs.id AND name = 'Hepatitis Profile Kit');
