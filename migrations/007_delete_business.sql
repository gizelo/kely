-- An owner can delete a business for good, with its posts, pictures and events. What its model calls cost stays, because
-- the spend caps are sums over these rows; they keep the ids of what is gone.
ALTER TABLE studio_spend DROP CONSTRAINT studio_spend_post_id_fkey, DROP CONSTRAINT studio_spend_brand_id_fkey;

CREATE OR REPLACE FUNCTION studio_event_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Set for one transaction, only by the deletion of a business.
  IF TG_OP = 'DELETE' AND current_setting('kely.deleting_business', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Studio events are append-only';
END $$;

-- The business used last is the one that opens next.
ALTER TABLE studio_brand ADD COLUMN opened_at timestamptz NOT NULL DEFAULT now();
UPDATE studio_brand SET opened_at=created_at;
