ALTER TABLE case_tests ADD COLUMN IF NOT EXISTS sample_state VARCHAR(16) NOT NULL DEFAULT 'WAITING';
ALTER TABLE case_tests ADD COLUMN IF NOT EXISTS sample_events JSON NULL;
-- Legacy tests with results cannot transition through collection again.
-- For unprocessed samples require staff to confirm receipt.
UPDATE case_tests ct SET sample_state=CASE
  WHEN ct.result_value IS NOT NULL OR EXISTS (SELECT 1 FROM case_results cr WHERE cr.case_test_id=ct.id)
  THEN 'RECEIVED' ELSE 'COLLECTED' END
WHERE ct.is_collected=1 AND ct.sample_state='WAITING' AND ct.sample_events IS NULL;
ALTER TABLE labs ALTER COLUMN skip_verification SET DEFAULT 0;
