ALTER TABLE studio_brand DROP CONSTRAINT studio_brand_language_check;
ALTER TABLE studio_brand ADD CONSTRAINT studio_brand_language_check CHECK(language IN ('en','de','ru','uk'));
