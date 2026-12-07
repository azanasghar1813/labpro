-- Add printable_range text column to tests and sub_tests for storing
-- human-readable reference intervals / interpretive bands (e.g. "Desirable <200; Borderline 200-239; High >=240").
ALTER TABLE tests ADD COLUMN IF NOT EXISTS printable_range TEXT NULL;
ALTER TABLE sub_tests ADD COLUMN IF NOT EXISTS printable_range TEXT NULL;
