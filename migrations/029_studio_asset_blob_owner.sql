-- Asset bytes carry their owner and reference the asset by (id, owner_id), like every other studio child table.
ALTER TABLE studio_asset ADD CONSTRAINT studio_asset_id_owner UNIQUE(id, owner_id);
ALTER TABLE studio_asset_blob ADD COLUMN owner_id text;
UPDATE studio_asset_blob b SET owner_id = a.owner_id FROM studio_asset a WHERE a.id = b.asset_id;
ALTER TABLE studio_asset_blob ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE studio_asset_blob ADD CONSTRAINT studio_asset_blob_owner FOREIGN KEY(asset_id, owner_id) REFERENCES studio_asset(id, owner_id);
