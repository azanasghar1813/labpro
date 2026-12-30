ALTER TABLE cases ADD COLUMN booking_key VARCHAR(64) NULL,
  ADD UNIQUE KEY uq_booking_key (lab_id, booking_key),
  ADD COLUMN visit_patient JSON NULL;
ALTER TABLE case_tests ADD COLUMN due_at DATETIME NULL,
  ADD COLUMN package_id BIGINT UNSIGNED NULL;
ALTER TABLE sync_log ADD COLUMN lab_id BIGINT UNSIGNED NULL;
