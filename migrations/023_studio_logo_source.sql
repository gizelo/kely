UPDATE studio_asset
SET meta = (meta - 'label') || jsonb_build_object('source', meta->>'label')
WHERE kind = 'logo' AND meta->>'label' IN ('site', 'upload');
