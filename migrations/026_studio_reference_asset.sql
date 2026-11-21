ALTER TABLE studio_asset DROP CONSTRAINT IF EXISTS studio_asset_kind_check;
ALTER TABLE studio_asset ADD CONSTRAINT studio_asset_kind_check CHECK(kind IN ('slide','export','logo','illustration','image','photo','reference'));
