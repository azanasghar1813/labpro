-- Phase 6 (testing & launch) — performance indexes found by the Phase 6
-- review. The hot list queries filter by lab + date/status, so the
-- single-column FK indexes alone forced extra row filtering:
--   cases:   Search / WorkList / Results / account-reports filter
--            lab_id + created_at (date range) and lab_id + status.
--   expenses: Expenses list + Account tab filter lab_id + expense_date.
-- Idempotent (IF NOT EXISTS), so a re-run of the migrate script is safe.
CREATE INDEX IF NOT EXISTS idx_cases_lab_created ON cases (lab_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cases_lab_status ON cases (lab_id, status);
CREATE INDEX IF NOT EXISTS idx_expenses_lab_date ON expenses (lab_id, expense_date);
