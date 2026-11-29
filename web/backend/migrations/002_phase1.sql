-- Phase 1 migration — result history, single-test results, signature on a
-- case, and reference ranges for single tests.
-- Reference ranges for the CBC sub-tests live in scripts/seed.js (applied
-- when the seed runs, which always follows migrations on a fresh database);
-- the UPDATEs below cover databases seeded before this migration existed.

CREATE TABLE IF NOT EXISTS case_result_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  case_test_id BIGINT UNSIGNED NOT NULL,
  sub_test_id BIGINT UNSIGNED NULL,
  result_value VARCHAR(255) NULL,
  flag ENUM('','LOW','HIGH','CRITICAL_LOW','CRITICAL_HIGH') NOT NULL DEFAULT '',
  entered_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_hist_casetest FOREIGN KEY (case_test_id) REFERENCES case_tests (id) ON DELETE CASCADE,
  CONSTRAINT fk_hist_subtest FOREIGN KEY (sub_test_id) REFERENCES sub_tests (id) ON DELETE CASCADE,
  CONSTRAINT fk_hist_operator FOREIGN KEY (entered_by) REFERENCES operators (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Patient photo from the booking form's Additional Info (§3.2).
ALTER TABLE patients ADD COLUMN IF NOT EXISTS photo MEDIUMTEXT NULL;

-- Per-parameter comments and an attached image (stored as a data URL) for
-- a saved result.
ALTER TABLE case_results ADD COLUMN IF NOT EXISTS comments TEXT NULL;
ALTER TABLE case_results ADD COLUMN IF NOT EXISTS attachment MEDIUMTEXT NULL;

-- Single-pattern tests have no sub-tests: their one result lives on the
-- case_test row itself, with its flag computed from the test's ranges.
ALTER TABLE case_tests ADD COLUMN IF NOT EXISTS result_value VARCHAR(255) NULL;
ALTER TABLE case_tests ADD COLUMN IF NOT EXISTS flag ENUM('','LOW','HIGH','CRITICAL_LOW','CRITICAL_HIGH') NOT NULL DEFAULT '';
ALTER TABLE case_tests ADD COLUMN IF NOT EXISTS result_comments TEXT NULL;

-- Reference ranges for single-pattern tests (same model as sub_tests).
ALTER TABLE tests ADD COLUMN IF NOT EXISTS ref_min DECIMAL(12,4) NULL;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS ref_max DECIMAL(12,4) NULL;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS min_critical DECIMAL(12,4) NULL;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS max_critical DECIMAL(12,4) NULL;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS ref_units VARCHAR(50) NULL;

-- Signature chosen when results are entered (Phase 1, §3.5).
-- No FK here: signatures are seeded per lab and the id is validated in the
-- API layer; keeping the migration portable across MariaDB versions.
ALTER TABLE cases ADD COLUMN IF NOT EXISTS signature_id BIGINT UNSIGNED NULL;

-- Reference ranges for the single tests named in the spec.
UPDATE tests SET ref_min = 0.60, ref_max = 1.20, min_critical = 0.30, max_critical = 5.00, ref_units = 'mg/dL'
  WHERE name = 'CREATININE (Serum)';
UPDATE tests SET ref_min = 40, ref_max = 70, min_critical = 20, max_critical = 200, ref_units = 'mg/dL'
  WHERE name = 'CSF Glucose';
