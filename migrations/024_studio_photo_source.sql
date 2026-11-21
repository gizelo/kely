UPDATE studio_asset
SET meta = (meta - 'label') || jsonb_build_object('source', 'upload')
WHERE kind = 'photo' AND meta->>'label' = 'upload' AND meta->>'source' IS NULL;
