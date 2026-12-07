-- Asset bytes kept in Postgres (KELY_STUDIO_ASSET_STORE=db) for hosts whose disk does not survive a restart.
CREATE TABLE IF NOT EXISTS studio_asset_blob (
  asset_id uuid PRIMARY KEY REFERENCES studio_asset(id),
  bytes bytea NOT NULL CHECK(octet_length(bytes) > 0)
);
-- PNG, JPEG, WebP, PDF and ZIP are already compressed; skip TOAST's compression attempt.
ALTER TABLE studio_asset_blob ALTER COLUMN bytes SET STORAGE EXTERNAL;
