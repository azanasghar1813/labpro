-- Phase 0 schema — all entities from PDF §6.5.
-- MariaDB/MySQL 10.11+. InnoDB, utf8mb4. Money is DECIMAL, never FLOAT.
-- Status flow: PENDING -> READY / VERIFIED / PRINTED / CANCELLED (§6.5).

CREATE TABLE IF NOT EXISTS labs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  slogan VARCHAR(255) NULL,
  email VARCHAR(255) NULL,
  phone VARCHAR(50) NULL,
  website VARCHAR(255) NULL,
  address TEXT NULL,
  timing VARCHAR(255) NULL,
  print_footer TEXT NULL,
  logo_path VARCHAR(500) NULL,
  -- Lab Setting toggles (§3.15)
  result_whatsapp_enable TINYINT(1) NOT NULL DEFAULT 1,
  reception_whatsapp_enable TINYINT(1) NOT NULL DEFAULT 1,
  skip_verification TINYINT(1) NOT NULL DEFAULT 1,
  same_day_report_hours INT NOT NULL DEFAULT 2,
  operator_discount_limit DECIMAL(5,2) NOT NULL DEFAULT 100.00,
  allow_print_with_balance TINYINT(1) NOT NULL DEFAULT 1,
  send_message_to_owner TINYINT(1) NOT NULL DEFAULT 0,
  send_message_to_consultant TINYINT(1) NOT NULL DEFAULT 0,
  welcome_message TEXT NULL,
  report_ready_message TEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS departments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The 25 permissions, exact names from PDF §3.16.
CREATE TABLE IF NOT EXISTS permissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS operators (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,               -- login User ID, e.g. "demo demo"
  password_hash VARCHAR(255) NOT NULL,      -- bcrypt; never store plain text
  designation VARCHAR(100) NULL,
  contact VARCHAR(50) NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'RECEPTION', -- Admin / RECEPTION / ...
  allow_login TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_operator_name_lab (lab_id, name),
  CONSTRAINT fk_operator_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS operator_permissions (
  operator_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (operator_id, permission_id),
  CONSTRAINT fk_opperm_operator FOREIGN KEY (operator_id) REFERENCES operators (id) ON DELETE CASCADE,
  CONSTRAINT fk_opperm_permission FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS collection_points (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  contact VARCHAR(50) NULL,
  address TEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cp_name_lab (lab_id, name),
  CONSTRAINT fk_cp_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS panels (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  contact VARCHAR(50) NULL,
  address TEXT NULL,
  email VARCHAR(255) NULL,
  print_rates VARCHAR(50) NULL,
  is_cash_panel TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_panel_name_lab (lab_id, name),
  CONSTRAINT fk_panel_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


CREATE TABLE IF NOT EXISTS consultants (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  mobile VARCHAR(50) NULL,
  address TEXT NULL,
  share_type ENUM('Percentage','Fixed') NULL,
  share_value DECIMAL(12,2) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_consultant_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS patients (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  mrn VARCHAR(50) NOT NULL UNIQUE,          -- Medical Record Number
  patient_number VARCHAR(50) NOT NULL UNIQUE, -- online-report login name (§3.3)
  password_hash VARCHAR(255) NULL,          -- online-report password (bcrypt)
  full_name VARCHAR(200) NOT NULL,
  phone VARCHAR(50) NULL,
  whatsapp_no VARCHAR(50) NULL,
  age INT NULL,
  age_unit ENUM('Y','M','D') NULL DEFAULT 'Y',
  gender ENUM('Male','Female') NULL,
  cnic VARCHAR(50) NULL,
  email VARCHAR(255) NULL,
  address TEXT NULL,
  passport VARCHAR(100) NULL,
  flight VARCHAR(100) NULL,
  ward VARCHAR(100) NULL DEFAULT 'OUTDOOR',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_patient_phone (phone),
  INDEX idx_patient_name (full_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  department_id BIGINT UNSIGNED NULL,
  name VARCHAR(255) NOT NULL,
  short_code VARCHAR(50) NULL,
  report_heading VARCHAR(255) NULL,
  price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  specimen VARCHAR(255) NULL,
  container VARCHAR(255) NULL,
  pattern ENUM('Single','Collection','Elisa','PCR','Misc','XRay','Histo','Micro','Widal') NOT NULL DEFAULT 'Single',
  due_hours INT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_special TINYINT(1) NOT NULL DEFAULT 0,
  is_semi_special TINYINT(1) NOT NULL DEFAULT 0,
  is_out_source TINYINT(1) NOT NULL DEFAULT 0,
  result_template TINYINT NOT NULL DEFAULT 1 COMMENT '1 Standard, 2 Range Chart',
  description TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_test_name (name),
  CONSTRAINT fk_test_department FOREIGN KEY (department_id) REFERENCES departments (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Per-test rate list for a panel (§6.5: Panel with per-test rate lists).
-- Defined after tests because it references both panels and tests.
CREATE TABLE IF NOT EXISTS panel_test_rates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  panel_id BIGINT UNSIGNED NOT NULL,
  test_id BIGINT UNSIGNED NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  is_authorized TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_panel_test (panel_id, test_id),
  CONSTRAINT fk_ptr_panel FOREIGN KEY (panel_id) REFERENCES panels (id) ON DELETE CASCADE,
  CONSTRAINT fk_ptr_test FOREIGN KEY (test_id) REFERENCES tests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Sub-tests / parameters of a collection test (§6.5). taid is the stable
-- formula token id (e.g. WBC {28591} in §3.23).
CREATE TABLE IF NOT EXISTS sub_tests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  test_id BIGINT UNSIGNED NOT NULL,
  taid INT UNSIGNED NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  units VARCHAR(50) NULL,
  ref_min DECIMAL(12,4) NULL,
  ref_max DECIMAL(12,4) NULL,
  ref_min_female DECIMAL(12,4) NULL,
  ref_max_female DECIMAL(12,4) NULL,
  min_critical DECIMAL(12,4) NULL,
  max_critical DECIMAL(12,4) NULL,
  printable TINYINT(1) NOT NULL DEFAULT 1,
  display_number INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- The original shipped duplicate display numbers (13 and 15 twice, §3.22).
  -- That defect is impossible here: one display number per test, enforced.
  UNIQUE KEY uq_subtest_display (test_id, display_number),
  CONSTRAINT fk_subtest_test FOREIGN KEY (test_id) REFERENCES tests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Display order is the sub_tests.display_number column itself (unique per
-- test, see above). This table keeps the audit trail of order changes.
CREATE TABLE IF NOT EXISTS test_sequence_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  test_id BIGINT UNSIGNED NOT NULL,
  sub_test_id BIGINT UNSIGNED NOT NULL,
  old_display_number INT UNSIGNED NULL,
  new_display_number INT UNSIGNED NOT NULL,
  changed_by BIGINT UNSIGNED NULL,
  changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_seqhist_test FOREIGN KEY (test_id) REFERENCES tests (id) ON DELETE CASCADE,
  CONSTRAINT fk_seqhist_subtest FOREIGN KEY (sub_test_id) REFERENCES sub_tests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS test_packages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(255) NOT NULL,
  search_code VARCHAR(50) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_package_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS package_tests (
  package_id BIGINT UNSIGNED NOT NULL,
  test_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (package_id, test_id),
  CONSTRAINT fk_pkgtest_package FOREIGN KEY (package_id) REFERENCES test_packages (id) ON DELETE CASCADE,
  CONSTRAINT fk_pkgtest_test FOREIGN KEY (test_id) REFERENCES tests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS formulas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  test_id BIGINT UNSIGNED NOT NULL,          -- collection test the formula belongs to
  result_sub_test_id BIGINT UNSIGNED NOT NULL, -- parameter the formula calculates
  formula_text TEXT NOT NULL,                -- uses {taid} tokens, e.g. {28591}
  round_decimals INT NOT NULL DEFAULT 1,
  invoke_on_sub_test_id BIGINT UNSIGNED NULL, -- "invoke when this parameter is entered"
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_formula_test FOREIGN KEY (test_id) REFERENCES tests (id) ON DELETE CASCADE,
  CONSTRAINT fk_formula_result FOREIGN KEY (result_sub_test_id) REFERENCES sub_tests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS outsource_labs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(255) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_outsource_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A case / booking: one patient visit holding one or more tests and one bill.
CREATE TABLE IF NOT EXISTS cases (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  case_id VARCHAR(50) NOT NULL UNIQUE,      -- e.g. 20261122
  patient_id BIGINT UNSIGNED NOT NULL,
  collection_point_id BIGINT UNSIGNED NULL,
  panel_id BIGINT UNSIGNED NULL,
  consultant_id BIGINT UNSIGNED NULL,
  lab_id BIGINT UNSIGNED NOT NULL,
  booked_by BIGINT UNSIGNED NULL,           -- operator
  due_at DATETIME NULL,
  status ENUM('PENDING','READY','VERIFIED','PRINTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  -- Billing (§6.5): total, discount %, discount amount, discount reason,
  -- net, paid (per payment mode, see case_payments), due_paid, balance.
  total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  discount_reason VARCHAR(255) NULL,
  net DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  paid DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  due_paid DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  balance DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  home_sample_collection TINYINT(1) NOT NULL DEFAULT 0,
  home_sample_address TEXT NULL,
  remarks TEXT NULL,
  send_slip_on_whatsapp TINYINT(1) NOT NULL DEFAULT 0,
  print_lab_copy TINYINT(1) NOT NULL DEFAULT 0,
  is_printed TINYINT(1) NOT NULL DEFAULT 0,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  ref_by VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_case_status (status),
  INDEX idx_case_created (created_at),
  CONSTRAINT fk_case_patient FOREIGN KEY (patient_id) REFERENCES patients (id),
  CONSTRAINT fk_case_cp FOREIGN KEY (collection_point_id) REFERENCES collection_points (id),
  CONSTRAINT fk_case_panel FOREIGN KEY (panel_id) REFERENCES panels (id),
  CONSTRAINT fk_case_consultant FOREIGN KEY (consultant_id) REFERENCES consultants (id),
  CONSTRAINT fk_case_lab FOREIGN KEY (lab_id) REFERENCES labs (id),
  CONSTRAINT fk_case_booked_by FOREIGN KEY (booked_by) REFERENCES operators (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS case_tests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  case_id BIGINT UNSIGNED NOT NULL,
  test_id BIGINT UNSIGNED NOT NULL,
  charges DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  discount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  net DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  is_urgent TINYINT(1) NOT NULL DEFAULT 0,
  is_collected TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Collected Yes immediately when Phlebotomy disabled (§3.2)',
  status ENUM('PENDING','READY','VERIFIED','PRINTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  outsource_lab_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_casetest_case FOREIGN KEY (case_id) REFERENCES cases (id) ON DELETE CASCADE,
  CONSTRAINT fk_casetest_test FOREIGN KEY (test_id) REFERENCES tests (id),
  CONSTRAINT fk_casetest_outsource FOREIGN KEY (outsource_lab_id) REFERENCES outsource_labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS case_results (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  case_test_id BIGINT UNSIGNED NOT NULL,
  sub_test_id BIGINT UNSIGNED NOT NULL,
  result_value VARCHAR(255) NULL,
  flag ENUM('','LOW','HIGH','CRITICAL_LOW','CRITICAL_HIGH') NOT NULL DEFAULT '',
  entered_by BIGINT UNSIGNED NULL,
  verified_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_case_result (case_test_id, sub_test_id),
  CONSTRAINT fk_result_casetest FOREIGN KEY (case_test_id) REFERENCES case_tests (id) ON DELETE CASCADE,
  CONSTRAINT fk_result_subtest FOREIGN KEY (sub_test_id) REFERENCES sub_tests (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS case_payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  case_id BIGINT UNSIGNED NOT NULL,
  payment_mode ENUM('Cash','Bank','JazzCash','Easypaisa','Bank Account','Card','Cheque','Online') NOT NULL DEFAULT 'Cash',
  amount DECIMAL(12,2) NOT NULL,
  is_due_payment TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = Pay Dues (due_paid), 0 = paid at booking',
  received_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payment_case FOREIGN KEY (case_id) REFERENCES cases (id) ON DELETE CASCADE,
  CONSTRAINT fk_payment_operator FOREIGN KEY (received_by) REFERENCES operators (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS inventory_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(255) NOT NULL,
  company VARCHAR(255) NULL,
  quantity INT NOT NULL DEFAULT 0,
  balance INT NOT NULL DEFAULT 0,
  expire_date DATE NULL,
  last_received DATE NULL,
  code VARCHAR(100) NULL,
  status VARCHAR(50) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_inventory_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS inventory_transactions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  inventory_item_id BIGINT UNSIGNED NOT NULL,
  type ENUM('IN','OUT') NOT NULL,
  quantity INT NOT NULL,
  notes TEXT NULL,
  recorded_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_invtxn_item FOREIGN KEY (inventory_item_id) REFERENCES inventory_items (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS expenses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  vendor VARCHAR(255) NOT NULL,
  purpose VARCHAR(255) NOT NULL,
  invoice_no VARCHAR(100) NULL,
  amount DECIMAL(12,2) NOT NULL,
  expense_date DATE NOT NULL,
  recorded_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_expense_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS support_tickets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  subject VARCHAR(255) NOT NULL,
  ticket_type VARCHAR(100) NULL,
  priority ENUM('Low','Medium','High') NOT NULL DEFAULT 'Low',
  description TEXT NULL,
  status ENUM('PENDING','IN_PROGRESS','RESOLVED','CLOSED') NOT NULL DEFAULT 'PENDING',
  reply TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_ticket_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Signatures: up to 8 doctors (§3.14). Position in report: Left/Center/Right.
CREATE TABLE IF NOT EXISTS signatures (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lab_id BIGINT UNSIGNED NOT NULL,
  slot_number TINYINT UNSIGNED NOT NULL COMMENT 'Doctor 1-8',
  doctor_name VARCHAR(255) NULL,
  qualifications VARCHAR(255) NULL,
  role VARCHAR(100) NULL,
  signature_image_path VARCHAR(500) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  position_in_report ENUM('Left','Center','Right') NOT NULL DEFAULT 'Left',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_signature_slot (lab_id, slot_number),
  CONSTRAINT fk_signature_lab FOREIGN KEY (lab_id) REFERENCES labs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
