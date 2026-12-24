-- Personal codes for the private beta. A code signs its holder into the one account it was made for; only its hash is stored.
CREATE TABLE studio_access_code (
  id uuid PRIMARY KEY,
  code_hash text NOT NULL UNIQUE CHECK(code_hash ~ '^[0-9a-f]{64}$'),
  user_id text NOT NULL UNIQUE REFERENCES "user"(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  disabled_at timestamptz
);
