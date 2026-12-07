ALTER TABLE "user" ADD COLUMN IF NOT EXISTS is_anonymous boolean NOT NULL DEFAULT false;

-- One row per guest account created, so creation can be limited per client and per hour.
CREATE TABLE IF NOT EXISTS studio_guest_grant (
  id uuid PRIMARY KEY,
  client_key text NOT NULL CHECK(length(client_key) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS studio_guest_grant_client ON studio_guest_grant(client_key, created_at DESC);
CREATE INDEX IF NOT EXISTS studio_guest_grant_created ON studio_guest_grant(created_at DESC);
