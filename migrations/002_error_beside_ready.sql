-- A failed re-read of a ready brand, or a failed rewrite of one version, keeps the status and records the error beside it.
ALTER TABLE studio_brand DROP CONSTRAINT studio_brand_check, ADD CONSTRAINT studio_brand_failed_has_error CHECK(status <> 'failed' OR error IS NOT NULL);
ALTER TABLE studio_post DROP CONSTRAINT studio_post_check, ADD CONSTRAINT studio_post_failed_has_error CHECK(status <> 'failed' OR error IS NOT NULL);
