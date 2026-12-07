-- Add specimen collection source to cases ('Taken in Lab', 'Brought to Lab', 'Produced in Lab').
ALTER TABLE cases
  ADD COLUMN IF NOT EXISTS specimen VARCHAR(64) NULL DEFAULT 'Taken in Lab';
