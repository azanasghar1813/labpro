-- Remove demo vendor & inventory item previously seeded by 005_phase5.sql (if unused).
DELETE FROM inventory_items
WHERE name = 'Hepatitis Profile Kit' AND company = 'Demo Diagnostics';

DELETE FROM vendors
WHERE name = 'General Supplier' AND contact = '0300-0000000' AND address = 'Main Bazaar'
  AND NOT EXISTS (SELECT 1 FROM expenses WHERE vendor_id = vendors.id);
