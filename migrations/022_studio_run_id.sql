ALTER TABLE studio_post ADD COLUMN IF NOT EXISTS run_id uuid;
ALTER TABLE studio_brand ADD COLUMN IF NOT EXISTS run_id uuid;
