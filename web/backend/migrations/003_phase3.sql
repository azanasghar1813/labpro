-- Phase 3 migration — Lab Setting report/slip fields, default panel,
-- test reference-range fields, per-test package prices.
-- MariaDB 10.11+. All ADD COLUMN use IF NOT EXISTS so the migration is
-- safe to re-run on a database seeded before Phase 3.

-- Lab Setting (§3.15): Slip tab template choice + Report tab settings.
ALTER TABLE labs ADD COLUMN IF NOT EXISTS default_slip_template INT NOT NULL DEFAULT 1;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS default_report_template INT NOT NULL DEFAULT 1;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS show_header TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS show_footer TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS show_signature TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS show_contact_info TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS margin_top DECIMAL(4,2) NOT NULL DEFAULT 0.50;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS margin_bottom DECIMAL(4,2) NOT NULL DEFAULT 0.50;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS margin_left DECIMAL(4,2) NOT NULL DEFAULT 0.50;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS margin_right DECIMAL(4,2) NOT NULL DEFAULT 0.50;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS header_height DECIMAL(4,2) NOT NULL DEFAULT 0.80;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS footer_height DECIMAL(4,2) NOT NULL DEFAULT 0.60;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS report_font VARCHAR(50) NOT NULL DEFAULT 'Arial';
ALTER TABLE labs ADD COLUMN IF NOT EXISTS report_font_size INT NOT NULL DEFAULT 11;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS print_with_balance TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE labs ADD COLUMN IF NOT EXISTS show_barcode TINYINT(1) NOT NULL DEFAULT 1;
-- Default panel for new bookings (§3.18 Assign Panel). No FK constraint
-- here: panels are lab-scoped and the API validates the id on assign.
ALTER TABLE labs ADD COLUMN IF NOT EXISTS default_panel_id BIGINT UNSIGNED NULL;

-- Test Setting (§3.25): female reference ranges + free-form test options
-- + printable flag for single-pattern tests (sub_tests already carry the
-- female ranges for collection-test parameters).
ALTER TABLE tests ADD COLUMN IF NOT EXISTS ref_min_female DECIMAL(12,4) NULL;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS ref_max_female DECIMAL(12,4) NULL;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS test_options TEXT NULL;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS printable TINYINT(1) NOT NULL DEFAULT 1;

-- Test Packages (§3.21): a per-test price inside a package, so a package
-- total is the sum of its tests' package prices (falling back to the
-- catalog price when no override is stored).
ALTER TABLE package_tests ADD COLUMN IF NOT EXISTS price DECIMAL(12,2) NULL;
