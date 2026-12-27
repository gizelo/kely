-- Languages are open now: the application checks the tag, the database only its shape.
ALTER TABLE studio_brand DROP CONSTRAINT studio_brand_language_check, ADD CONSTRAINT studio_brand_language_check CHECK(language ~ '^[a-z]{2,3}$');

-- The files of a site's own open font are kept with the brand and used on its slides.
ALTER TABLE studio_asset
  DROP CONSTRAINT studio_asset_kind_check, ADD CONSTRAINT studio_asset_kind_check CHECK(kind IN ('slide','export','logo','illustration','image','photo','reference','font')),
  DROP CONSTRAINT studio_asset_content_type_check, ADD CONSTRAINT studio_asset_content_type_check CHECK(content_type IN ('image/png','image/jpeg','image/webp','image/svg+xml','application/pdf','application/zip','text/plain; charset=utf-8','font/ttf')),
  DROP CONSTRAINT studio_asset_storage_key_check, ADD CONSTRAINT studio_asset_storage_key_check CHECK(storage_key ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(png|jpg|webp|svg|pdf|zip|txt|ttf)$');

-- A business is ready as soon as its site has been read; there is no confirming step.
UPDATE studio_brand SET status='ready' WHERE status='review' AND brief IS NOT NULL;
UPDATE studio_brand SET status='draft' WHERE status='review';
