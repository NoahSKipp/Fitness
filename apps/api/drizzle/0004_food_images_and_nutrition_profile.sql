-- Anvil v0.3.0: food metadata/images & nutrition target mode / TDEE calculator profile

ALTER TABLE foods
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS nutriscore_grade TEXT,
  ADD COLUMN IF NOT EXISTS ingredients_text TEXT,
  ADD COLUMN IF NOT EXISTS serving_label TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS nutrition_target_mode TEXT NOT NULL DEFAULT 'split',
  ADD COLUMN IF NOT EXISTS nutrition_profile JSONB;
