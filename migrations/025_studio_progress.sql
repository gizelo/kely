ALTER TABLE studio_post ADD COLUMN IF NOT EXISTS progress jsonb;
ALTER TABLE studio_post ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE studio_post ADD COLUMN IF NOT EXISTS job_inferred boolean NOT NULL DEFAULT false;
ALTER TABLE studio_brand ADD COLUMN IF NOT EXISTS progress jsonb;
