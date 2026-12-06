-- Phase 7 performance indexes (F-07): cover high-traffic joins on
-- cases(patient_id), case_tests(test_id), case_results(sub_test_id),
-- and case_payments(case_id, created_at).
CREATE INDEX IF NOT EXISTS idx_cases_patient_id ON cases(patient_id);
CREATE INDEX IF NOT EXISTS idx_case_tests_test_id ON case_tests(test_id);
CREATE INDEX IF NOT EXISTS idx_case_results_sub_test_id ON case_results(sub_test_id);
CREATE INDEX IF NOT EXISTS idx_case_payments_case_created ON case_payments(case_id, created_at);
