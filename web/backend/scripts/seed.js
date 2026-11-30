// Seed script — inserts the reference data named in the PDF spec.
// Idempotent: safe to re-run (INSERT ... ON DUPLICATE KEY UPDATE /
// existence checks). Run after migrations:  npm run migrate && npm run seed
//
// DEFAULT CREDENTIALS (change before real production use):
//   Lab login  admin / admin   (Admin, all 25 permissions)
//   Lab login  demo1122 / demo123   (RECEPTION; Dashboard, Reception,
//                                      Search, WorkList, Password)
//   Patient login (online report)  4055934 / patient123
// The demo1122 password was not recorded in the spec; "demo123" is a seed
// choice so the second operator can actually sign in.
const bcrypt = require('bcryptjs');
const { pool } = require('../src/db');

// The 25 permissions, exact names from PDF §3.16.
const PERMISSIONS = [
  'Reception', 'Result Entry', 'Verification', 'Phlebotomy', 'Inventory',
  'Expenses', 'Admin Panel', 'Lab Setting', 'Users', 'Reports', 'Test Setting',
  'Collection Point', 'Panel', 'Signature', 'Operator', 'Audit', 'Dashboard',
  'Search', 'Consultant', 'WorkList', 'Critical', 'Account Reports', 'Setting',
  'Support', 'Password',
];

// Haematology and Bio Chemistry are named in the spec (§3.17/§3.19); the
// rest are standard laboratory departments, added so Test Setting has a
// complete department list to work with in Phase 3.
const DEPARTMENTS = ['Haematology', 'Bio Chemistry', 'Microbiology', 'Histopathology', 'Serology', 'Immunology', 'Clinical Pathology', 'Molecular Biology'];

const CONSULTANTS = [
  'Self', 'Dr. Muhammad Irfan', 'Dr. Muhammad Waqas', 'Dr. Muhammad Javed',
  'Dr. Muhammad Akram', 'Dr. Shahid Munir', 'Dr. Naveed Akram', 'Dr. Imran',
  'Dr. Muhammad Ashfaq', 'Dr. Abid', 'Dr. Muhammad Arslan',
  'Dr. Muhammad Imran', 'Dr. Muhammad Akmal',
];

// §3.14 — doctors 1-3 active, doctor 4 inactive, slots 5-8 blank/inactive.
const SIGNATURES = [
  { slot: 1, name: 'Dr Sohail Asghar Uppal', qualifications: 'MBBS, MPhil, PhD Histopathology', position: 'Left', active: 1 },
  { slot: 2, name: 'Dr Hafiz Mohd Anas', qualifications: 'MBBS, MPhil, PhD Histopathology', position: 'Center', active: 1 },
  { slot: 3, name: 'Dr Sundas Mehfooz', qualifications: 'MBBS, FCPS Pathology', position: 'Right', active: 1 },
  { slot: 4, name: 'Dr Mohd Aslam', qualifications: null, position: 'Left', active: 0 },
  { slot: 5, name: null, qualifications: null, position: 'Left', active: 0 },
  { slot: 6, name: null, qualifications: null, position: 'Left', active: 0 },
  { slot: 7, name: null, qualifications: null, position: 'Left', active: 0 },
  { slot: 8, name: null, qualifications: null, position: 'Left', active: 0 },
];

// Tests explicitly named in the PDF (§3.2, §3.19, §3.20, §3.30).
// The full 992-test catalog is managed via Test Setting in Phase 3 —
// this seed deliberately does NOT invent hundreds of fake test names.
const TESTS = [
  { name: 'CBC', dept: 'Haematology', price: 900, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Collection' },
  { name: 'CBC (Dengue)', dept: 'Haematology', price: 900, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Collection' },
  { name: 'Sputum Cytology', dept: 'Histopathology', price: 725, specimen: 'Sputum', container: 'Sterile container', pattern: 'Histo' },
  { name: 'Stool C/S', dept: 'Microbiology', price: 2500, specimen: 'Stool', container: 'Sterile container', pattern: 'Micro' },
  { name: 'CSF Glucose', dept: 'Bio Chemistry', price: 125, specimen: 'CSF', container: 'Plain tube', pattern: 'Single', refMin: 40, refMax: 70, critMin: 20, critMax: 200, units: 'mg/dL' },
  { name: 'Thrombophilia', dept: 'Haematology', price: 11500, specimen: 'Blood', container: 'Citrate tube', pattern: 'Single' },
  { name: 'TORCH', dept: 'Serology', price: 9000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'CREATININE (Serum)', dept: 'Bio Chemistry', price: 400, specimen: 'Serum', container: 'Plain tube', pattern: 'Single', refMin: 0.6, refMax: 1.2, critMin: 0.3, critMax: 5, units: 'mg/dL' },
];


// Extended generic seed catalog (Phase 3): standard lab tests with
// typical Pakistani lab prices, added so Test Prices pagination/search
// are genuinely testable (~120 tests total). These are seed data only —
// the lab manages its real catalog via Test Setting. They are NOT the
// vendor's 992-test list (which we do not have) and prices are not the
// vendor's prices.
const EXTRA_TESTS = [
  { name: 'Complete Blood Count (CBC)', dept: 'Haematology', price: 900, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Collection' },
  { name: 'Haemoglobin (Hb)', dept: 'Haematology', price: 300, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Erythrocyte Sedimentation Rate (ESR)', dept: 'Haematology', price: 300, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Platelet Count', dept: 'Haematology', price: 400, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Peripheral Blood Film', dept: 'Haematology', price: 800, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Blood Group (ABO & Rh)', dept: 'Haematology', price: 300, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Prothrombin Time (PT/INR)', dept: 'Haematology', price: 1200, specimen: 'Citrate blood', container: 'Citrate tube', pattern: 'Single' },
  { name: 'APTT', dept: 'Haematology', price: 1200, specimen: 'Citrate blood', container: 'Citrate tube', pattern: 'Single' },
  { name: 'D-Dimer', dept: 'Haematology', price: 3500, specimen: 'Citrate blood', container: 'Citrate tube', pattern: 'Single' },
  { name: 'Ferritin', dept: 'Haematology', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Iron Studies', dept: 'Haematology', price: 3000, specimen: 'Serum', container: 'Plain tube', pattern: 'Collection' },
  { name: 'Vitamin B12', dept: 'Bio Chemistry', price: 3500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Folate (Folic Acid)', dept: 'Bio Chemistry', price: 3000, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Lipid Profile', dept: 'Bio Chemistry', price: 1800, specimen: 'Serum (fasting)', container: 'Plain tube', pattern: 'Collection' },
  { name: 'Liver Function Tests (LFT)', dept: 'Bio Chemistry', price: 1800, specimen: 'Serum', container: 'Plain tube', pattern: 'Collection' },
  { name: 'Renal Function Tests (RFT)', dept: 'Bio Chemistry', price: 1800, specimen: 'Serum', container: 'Plain tube', pattern: 'Collection' },
  { name: 'Blood Sugar Fasting (FBS)', dept: 'Bio Chemistry', price: 300, specimen: 'Fluoride plasma', container: 'Fluoride tube', pattern: 'Single' },
  { name: 'Blood Sugar Random (RBS)', dept: 'Bio Chemistry', price: 300, specimen: 'Fluoride plasma', container: 'Fluoride tube', pattern: 'Single' },
  { name: 'HbA1c (Glycated Haemoglobin)', dept: 'Bio Chemistry', price: 1500, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Oral Glucose Tolerance Test (OGTT)', dept: 'Bio Chemistry', price: 1200, specimen: 'Fluoride plasma', container: 'Fluoride tube', pattern: 'Collection' },
  { name: 'Urea (Blood Urea)', dept: 'Bio Chemistry', price: 400, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Uric Acid (Serum)', dept: 'Bio Chemistry', price: 500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Sodium (Na)', dept: 'Bio Chemistry', price: 400, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Potassium (K)', dept: 'Bio Chemistry', price: 400, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Chloride (Cl)', dept: 'Bio Chemistry', price: 400, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Calcium (Serum)', dept: 'Bio Chemistry', price: 600, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Magnesium (Serum)', dept: 'Bio Chemistry', price: 800, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Phosphorus (Serum)', dept: 'Bio Chemistry', price: 600, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Bilirubin Total', dept: 'Bio Chemistry', price: 500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Bilirubin Direct', dept: 'Bio Chemistry', price: 500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'SGPT (ALT)', dept: 'Bio Chemistry', price: 500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'SGOT (AST)', dept: 'Bio Chemistry', price: 500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Alkaline Phosphatase (ALP)', dept: 'Bio Chemistry', price: 500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Total Protein', dept: 'Bio Chemistry', price: 500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Albumin (Serum)', dept: 'Bio Chemistry', price: 500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Gamma GT (GGT)', dept: 'Bio Chemistry', price: 700, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'LDH', dept: 'Bio Chemistry', price: 900, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'CK (CPK)', dept: 'Bio Chemistry', price: 900, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'CK-MB', dept: 'Bio Chemistry', price: 1500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Troponin I', dept: 'Bio Chemistry', price: 3500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Thyroid Stimulating Hormone (TSH)', dept: 'Bio Chemistry', price: 1500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Free T3', dept: 'Bio Chemistry', price: 1500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Free T4', dept: 'Bio Chemistry', price: 1500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Thyroid Profile (T3, T4, TSH)', dept: 'Bio Chemistry', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Collection' },
  { name: 'Vitamin D (25-OH)', dept: 'Bio Chemistry', price: 4000, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Prolactin', dept: 'Bio Chemistry', price: 1800, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Testosterone Total', dept: 'Bio Chemistry', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'LH', dept: 'Bio Chemistry', price: 1800, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'FSH', dept: 'Bio Chemistry', price: 1800, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Beta HCG (Pregnancy Test)', dept: 'Bio Chemistry', price: 1800, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'PSA Total', dept: 'Bio Chemistry', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Cortisol (Morning)', dept: 'Bio Chemistry', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Insulin Fasting', dept: 'Bio Chemistry', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'CRP (C-Reactive Protein)', dept: 'Bio Chemistry', price: 1500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Urine Complete Examination', dept: 'Clinical Pathology', price: 500, specimen: 'Urine', container: 'Sterile container', pattern: 'Collection' },
  { name: 'Urine Culture & Sensitivity', dept: 'Microbiology', price: 2500, specimen: 'Urine', container: 'Sterile container', pattern: 'Micro' },
  { name: 'Stool Complete Examination', dept: 'Clinical Pathology', price: 500, specimen: 'Stool', container: 'Sterile container', pattern: 'Collection' },
  { name: 'Stool Culture & Sensitivity', dept: 'Microbiology', price: 2500, specimen: 'Stool', container: 'Sterile container', pattern: 'Micro' },
  { name: 'Blood Culture & Sensitivity', dept: 'Microbiology', price: 3500, specimen: 'Blood', container: 'Blood culture bottle', pattern: 'Micro' },
  { name: 'Sputum Culture & Sensitivity', dept: 'Microbiology', price: 2500, specimen: 'Sputum', container: 'Sterile container', pattern: 'Micro' },
  { name: 'Throat Swab Culture', dept: 'Microbiology', price: 2000, specimen: 'Throat swab', container: 'Swab', pattern: 'Micro' },
  { name: 'Wound Swab Culture', dept: 'Microbiology', price: 2000, specimen: 'Wound swab', container: 'Swab', pattern: 'Micro' },
  { name: 'Hepatitis B Surface Antigen (HBsAg)', dept: 'Serology', price: 1500, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Hepatitis C Antibody (Anti-HCV)', dept: 'Serology', price: 1500, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'HIV Antibody (Anti-HIV)', dept: 'Serology', price: 2000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Dengue NS1 Antigen', dept: 'Serology', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Dengue IgG / IgM', dept: 'Serology', price: 3000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Widal Test', dept: 'Serology', price: 800, specimen: 'Serum', container: 'Plain tube', pattern: 'Widal' },
  { name: 'Typhidot IgG / IgM', dept: 'Serology', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Malaria Parasite (MP) Smear', dept: 'Microbiology', price: 500, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Micro' },
  { name: 'AFB Smear (Sputum)', dept: 'Microbiology', price: 800, specimen: 'Sputum', container: 'Sterile container', pattern: 'Micro' },
  { name: 'GeneXpert MTB/RIF', dept: 'Molecular Biology', price: 8000, specimen: 'Sputum', container: 'Sterile container', pattern: 'PCR' },
  { name: 'COVID-19 PCR', dept: 'Molecular Biology', price: 6500, specimen: 'Nasopharyngeal swab', container: 'VTM tube', pattern: 'PCR' },
  { name: 'Hepatitis B PCR (Viral Load)', dept: 'Molecular Biology', price: 12000, specimen: 'Plasma', container: 'EDTA tube', pattern: 'PCR' },
  { name: 'Hepatitis C PCR (Viral Load)', dept: 'Molecular Biology', price: 12000, specimen: 'Plasma', container: 'EDTA tube', pattern: 'PCR' },
  { name: 'Semen Analysis', dept: 'Clinical Pathology', price: 1500, specimen: 'Semen', container: 'Sterile container', pattern: 'Collection' },
  { name: 'Pap Smear', dept: 'Histopathology', price: 2500, specimen: 'Cervical smear', container: 'Slide', pattern: 'Histo' },
  { name: 'FNAC', dept: 'Histopathology', price: 4000, specimen: 'Aspirate', container: 'Slide', pattern: 'Histo' },
  { name: 'Biopsy (Histopathology)', dept: 'Histopathology', price: 6000, specimen: 'Tissue', container: 'Formalin container', pattern: 'Histo' },
  { name: 'H. Pylori Antigen (Stool)', dept: 'Microbiology', price: 2500, specimen: 'Stool', container: 'Sterile container', pattern: 'Elisa' },
  { name: 'H. Pylori Antibody (IgG)', dept: 'Serology', price: 2000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Rheumatoid Factor (RA)', dept: 'Immunology', price: 1500, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'ANA (Antinuclear Antibody)', dept: 'Immunology', price: 3500, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Anti-CCP', dept: 'Immunology', price: 4500, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'ASO Titre', dept: 'Immunology', price: 1200, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Anti-DNA (dsDNA)', dept: 'Immunology', price: 4000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Electrolytes (Na, K, Cl)', dept: 'Bio Chemistry', price: 1200, specimen: 'Serum', container: 'Plain tube', pattern: 'Collection' },
  { name: 'Amylase (Serum)', dept: 'Bio Chemistry', price: 900, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Lipase (Serum)', dept: 'Bio Chemistry', price: 1200, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Blood Gas Analysis (ABG)', dept: 'Bio Chemistry', price: 2500, specimen: 'Arterial blood', container: 'Heparinised syringe', pattern: 'Collection' },
  { name: 'G6PD Screening', dept: 'Haematology', price: 2000, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Hb Electrophoresis', dept: 'Haematology', price: 5000, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Bone Marrow Examination', dept: 'Haematology', price: 8000, specimen: 'Bone marrow aspirate', container: 'Slide', pattern: 'Histo' },
  { name: 'Coagulation Profile (PT, APTT)', dept: 'Haematology', price: 2000, specimen: 'Citrate blood', container: 'Citrate tube', pattern: 'Collection' },
  { name: 'Fibrinogen', dept: 'Haematology', price: 1800, specimen: 'Citrate blood', container: 'Citrate tube', pattern: 'Single' },
  { name: 'Reticulocyte Count', dept: 'Haematology', price: 600, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Direct Coombs Test', dept: 'Haematology', price: 1000, specimen: 'CP/EDTA 3 ml', container: 'CP/EDTA 3 ml', pattern: 'Single' },
  { name: 'Indirect Coombs Test', dept: 'Haematology', price: 1200, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Urine Pregnancy Test (UPT)', dept: 'Clinical Pathology', price: 300, specimen: 'Urine', container: 'Sterile container', pattern: 'Single' },
  { name: 'Urine Protein / Creatinine Ratio', dept: 'Bio Chemistry', price: 1500, specimen: 'Urine', container: 'Sterile container', pattern: 'Collection' },
  { name: '24 Hour Urine Protein', dept: 'Bio Chemistry', price: 2000, specimen: '24h urine', container: 'Container', pattern: 'Collection' },
  { name: 'Ketones (Urine)', dept: 'Clinical Pathology', price: 300, specimen: 'Urine', container: 'Sterile container', pattern: 'Single' },
  { name: 'Occult Blood (Stool)', dept: 'Clinical Pathology', price: 500, specimen: 'Stool', container: 'Sterile container', pattern: 'Single' },
  { name: 'Gram Stain', dept: 'Microbiology', price: 800, specimen: 'Swab / fluid', container: 'Sterile container', pattern: 'Micro' },
  { name: 'KOH Mount (Fungal Smear)', dept: 'Microbiology', price: 800, specimen: 'Skin scraping', container: 'Sterile container', pattern: 'Micro' },
  { name: 'Chlamydia PCR', dept: 'Molecular Biology', price: 8000, specimen: 'Swab', container: 'VTM tube', pattern: 'PCR' },
  { name: 'TORCH IgG / IgM Panel', dept: 'Serology', price: 12000, specimen: 'Serum', container: 'Plain tube', pattern: 'Collection' },
  { name: 'Rubella IgG', dept: 'Serology', price: 2000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'CMV IgG / IgM', dept: 'Serology', price: 4000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Herpes Simplex IgG / IgM', dept: 'Serology', price: 4000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Toxoplasma IgG / IgM', dept: 'Serology', price: 4000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'VDRL (Syphilis Screening)', dept: 'Serology', price: 800, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Anti-HBs (Hepatitis B Immunity)', dept: 'Serology', price: 1800, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'HBeAg', dept: 'Serology', price: 2000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'Anti-HBe', dept: 'Serology', price: 2000, specimen: 'Serum', container: 'Plain tube', pattern: 'Elisa' },
  { name: 'CEA (Tumour Marker)', dept: 'Bio Chemistry', price: 3500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'CA-125 (Tumour Marker)', dept: 'Bio Chemistry', price: 3500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'AFP (Alpha Fetoprotein)', dept: 'Bio Chemistry', price: 3500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
  { name: 'Free PSA', dept: 'Bio Chemistry', price: 2500, specimen: 'Serum', container: 'Plain tube', pattern: 'Single' },
];

// CBC sub-tests (§3.22) with CORRECTED unique display numbers 1-28.
// The original shipped duplicates at 13 and 15; the schema's
// UNIQUE(test_id, display_number) makes that defect impossible here.
// taid values follow the §3.23 example (WBC {28591}) in display order.
// Reference ranges are standard adult-male ranges; the 21 demo values in
// §3.5 (WBC 7.5 … ESR 5) all fall inside them. Critical limits drive the
// CRITICAL_LOW / CRITICAL_HIGH flags used by the Critical list (§3.10).
// [name, units, refMin, refMax, critMin, critMax]
const CBC_SUB_TESTS = [
  ['WBC', 'x10^3/uL', 4.0, 11.0, 2.0, 20.0],
  ['RBC', 'x10^6/uL', 4.5, 5.5, 3.0, 7.0],
  ['Haemoglobin', 'g/dL', 13.0, 17.0, 7.0, 20.0],
  ['PCV', '%', 40.0, 50.0, 20.0, 60.0],
  ['MCV', 'fL', 80.0, 100.0, 60.0, 120.0],
  ['MCH', 'pg', 27.0, 33.0, 20.0, 40.0],
  ['MCHC', 'g/dL', 32.0, 36.0, 28.0, 40.0],
  ['Platelet', 'x10^3/uL', 150.0, 400.0, 50.0, 1000.0],
  ['Lymphocytes%', '%', 20.0, 40.0, 5.0, 80.0],
  ['MXD%', '%', 0.0, 15.0, null, 30.0],
  ['Neutrophils%', '%', 40.0, 75.0, 10.0, 90.0],
  ['Lymphocytes#', 'x10^3/uL', 1.0, 4.0, 0.2, 10.0],
  ['Monocytes', '%', 2.0, 10.0, 0.0, 20.0],
  ['MXD', '%', 0.0, 10.0, null, 20.0],
  ['Neutrophils#', 'x10^3/uL', 2.0, 7.5, 0.5, 15.0],
  ['Eosinophils', '%', 1.0, 6.0, 0.0, 20.0],
  ['RDW-SD', 'fL', 39.0, 46.0, 30.0, 60.0],
  ['RDW-CV', '%', 11.5, 14.5, 9.0, 20.0],
  ['PDW', 'fL', 9.0, 17.0, 5.0, 25.0],
  ['MPV', 'fL', 7.0, 11.0, 4.0, 15.0],
  ['P-LCR', '%', 13.0, 43.0, 5.0, 60.0],
  ['PCT', '%', 0.15, 0.35, 0.05, 1.0],
  ['Basophils', '%', 0.0, 2.0, null, 10.0],
  ['Metamyelocytes', '%', 0.0, 1.0, null, 5.0],
  ['Promyelocytes', '%', 0.0, 1.0, null, 5.0],
  ['Blast Cells', '%', 0.0, 1.0, null, 5.0],
  ['Neucleated RBCs', '/100 WBC', 0.0, 1.0, null, 5.0],
  ['ESR', 'mm/hr', 0.0, 15.0, null, 100.0],
];

async function main() {
  const adminHash = await bcrypt.hash('admin', 10);
  const labHash = await bcrypt.hash('demo123', 10);
  const patientHash = await bcrypt.hash('patient123', 10);

  for (const name of PERMISSIONS) {
    await pool.query('INSERT INTO permissions (name) VALUES (?) ON DUPLICATE KEY UPDATE name = name', [name]);
  }
  for (const name of DEPARTMENTS) {
    await pool.query('INSERT INTO departments (name) VALUES (?) ON DUPLICATE KEY UPDATE name = name', [name]);
  }

  // labs has no unique key on name, so check first (keeps re-runs idempotent).
  // Rebrand (Phase 3): an older database still holds the seed lab under
  // its old name — rename it in place so a re-seed fixes the live DB too.
  await pool.query("UPDATE labs SET name = 'Tayyah Medical Store' WHERE name = 'Demo Lab'");
  let [[lab]] = await pool.query("SELECT id FROM labs WHERE name = 'Tayyah Medical Store' ORDER BY id LIMIT 1");
  if (!lab) {
    await pool.query(
      `INSERT INTO labs (name, slogan, phone, welcome_message, report_ready_message)
       VALUES ('Tayyah Medical Store', 'We Provide Quality and Economy Together', '0300-0000000',
         'Dear {patient_name} ({age_gender}) Thank you for visiting us. Total Bill: {total_bill} Discount: {discount} Net Bill: {net_bill} Paid: {paid} Balance: {balance}',
         'Dear {patient_name} Your report is ready. View it here: {report_link}')`,
    );
    [[lab]] = await pool.query("SELECT id FROM labs WHERE name = 'Tayyah Medical Store' ORDER BY id LIMIT 1");
  }
  const labId = lab.id;

  for (const cp of [
    { name: 'DEMO', contact: '0300-0000000', address: 'Demo Address' },
    { name: 'DEMO Lab', contact: '0300-1111111', address: 'DEMO Lab' },
  ]) {
    await pool.query(
      `INSERT INTO collection_points (lab_id, name, contact, address) VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE contact = VALUES(contact), address = VALUES(address)`,
      [labId, cp.name, cp.contact, cp.address],
    );
  }

  await pool.query(
    `INSERT INTO panels (lab_id, name, contact, address, email, print_rates, is_cash_panel)
     VALUES (?,?,?,?,?,?,1)
     ON DUPLICATE KEY UPDATE contact = VALUES(contact), email = VALUES(email)`,
    [labId, 'DEMO', '000-000000', 'N/A', 'info@pathcaresoft.com', 'Nothing'],
  );

  for (const name of CONSULTANTS) {
    const [rows] = await pool.query('SELECT id FROM consultants WHERE lab_id = ? AND name = ?', [labId, name]);
    if (rows.length === 0) await pool.query('INSERT INTO consultants (lab_id, name) VALUES (?,?)', [labId, name]);
  }

  for (const s of SIGNATURES) {
    await pool.query(
      `INSERT INTO signatures (lab_id, slot_number, doctor_name, qualifications, position_in_report, is_active)
       VALUES (?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE doctor_name = VALUES(doctor_name), qualifications = VALUES(qualifications),
         position_in_report = VALUES(position_in_report), is_active = VALUES(is_active)`,
      [labId, s.slot, s.name, s.qualifications, s.position, s.active],
    );
  }

  // Operators (default credentials — see header comment).
  const operators = [
    { name: 'admin', hash: adminHash, role: 'Admin', designation: 'Admin', contact: '0300-0000000', perms: PERMISSIONS },
    { name: 'demo1122', hash: labHash, role: 'RECEPTION', designation: 'Receptionist', contact: '0300-0000000', perms: ['Dashboard', 'Reception', 'Search', 'WorkList', 'Password'] },
  ];
  for (const op of operators) {
    await pool.query(
      `INSERT INTO operators (lab_id, name, password_hash, designation, contact, role)
       VALUES (?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = VALUES(role)`,
      [labId, op.name, op.hash, op.designation, op.contact, op.role],
    );
    const [[row]] = await pool.query('SELECT id FROM operators WHERE lab_id = ? AND name = ?', [labId, op.name]);
    await pool.query('DELETE FROM operator_permissions WHERE operator_id = ?', [row.id]);
    for (const perm of op.perms) {
      const [[p]] = await pool.query('SELECT id FROM permissions WHERE name = ?', [perm]);
      await pool.query('INSERT INTO operator_permissions (operator_id, permission_id) VALUES (?,?)', [row.id, p.id]);
    }
  }

  // Demo patient for the Patient (online-report) login.
  await pool.query(
    `INSERT INTO patients (mrn, patient_number, password_hash, full_name, phone, age, age_unit, gender)
     VALUES ('4055934','4055934',?, 'Demo Patient', '0300-0000001', 30, 'Y', 'Male')
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)`,
    [patientHash],
  );

  // Test catalog (spec-named tests only).
  const deptIds = {};
  const [depts] = await pool.query('SELECT id, name FROM departments');
  for (const d of depts) deptIds[d.name] = d.id;
  for (const t of TESTS) {
    await pool.query(
      `INSERT INTO tests (department_id, name, price, specimen, container, pattern, ref_min, ref_max, min_critical, max_critical, ref_units)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE price = VALUES(price), specimen = VALUES(specimen),
         container = VALUES(container), pattern = VALUES(pattern), department_id = VALUES(department_id),
         ref_min = VALUES(ref_min), ref_max = VALUES(ref_max),
         min_critical = VALUES(min_critical), max_critical = VALUES(max_critical), ref_units = VALUES(ref_units)`,
      [deptIds[t.dept], t.name, t.price, t.specimen, t.container, t.pattern,
       t.refMin ?? null, t.refMax ?? null, t.critMin ?? null, t.critMax ?? null, t.units ?? null],
    );
  }

  for (const t of EXTRA_TESTS) {
    await pool.query(
      `INSERT INTO tests (department_id, name, price, specimen, container, pattern)
       VALUES (?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE price = VALUES(price), specimen = VALUES(specimen),
         container = VALUES(container), pattern = VALUES(pattern), department_id = VALUES(department_id)`,
      [deptIds[t.dept], t.name, t.price, t.specimen, t.container, t.pattern],
    );
  }

  // CBC sub-tests with unique display numbers 1-28 and taids 28591-28618,
  // plus units, reference ranges and critical limits (see table above).
  const [[cbc]] = await pool.query("SELECT id FROM tests WHERE name = 'CBC'");
  for (let i = 0; i < CBC_SUB_TESTS.length; i += 1) {
    const [name, units, refMin, refMax, critMin, critMax] = CBC_SUB_TESTS[i];
    await pool.query(
      `INSERT INTO sub_tests (test_id, taid, name, display_number, units, ref_min, ref_max, min_critical, max_critical)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), display_number = VALUES(display_number),
         units = VALUES(units), ref_min = VALUES(ref_min), ref_max = VALUES(ref_max),
         min_critical = VALUES(min_critical), max_critical = VALUES(max_critical)`,
      [cbc.id, 28591 + i, name, i + 1, units, refMin, refMax, critMin, critMax],
    );
  }

  console.log('Seed complete.');
  console.log('  Lab logins: admin / admin (Admin, all 25 permissions); demo1122 / demo123 (RECEPTION)');
  console.log('  Patient login: 4055934 / patient123');
  console.log(`  Tests seeded: 8 named tests + ${EXTRA_TESTS.length} generic seed tests + CBC with 28 sub-tests (display numbers 1-28, unique)`);
  await pool.end();
}

main().catch((err) => { console.error(err); process.exit(1); });
