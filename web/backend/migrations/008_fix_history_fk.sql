-- Ensure case_result_history.sub_test_id allows NULL for single-pattern tests.
ALTER TABLE case_result_history MODIFY COLUMN sub_test_id BIGINT UNSIGNED NULL;
