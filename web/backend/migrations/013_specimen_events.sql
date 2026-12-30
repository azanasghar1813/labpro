ALTER TABLE case_tests
  ADD COLUMN sample_state VARCHAR(16) NOT NULL DEFAULT 'WAITING',
  ADD COLUMN sample_events JSON NULL;
UPDATE case_tests SET sample_state='RECEIVED' WHERE is_collected=1;
ALTER TABLE labs ALTER COLUMN skip_verification SET DEFAULT 0;
