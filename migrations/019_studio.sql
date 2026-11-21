CREATE TABLE IF NOT EXISTS studio_brand (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user"(id),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
  website text NOT NULL DEFAULT '' CHECK(length(website) <= 2000),
  language text NOT NULL CHECK(language IN ('en','de','ru')),
  facts jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(facts) = 'array'),
  examples jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(examples) = 'array'),
  brief jsonb CHECK(brief IS NULL OR jsonb_typeof(brief) = 'object'),
  kit jsonb CHECK(kit IS NULL OR jsonb_typeof(kit) = 'object'),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','analyzing','review','ready','failed')),
  error jsonb CHECK(error IS NULL OR jsonb_typeof(error) = 'object'),
  canned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, owner_id),
  CHECK((status = 'failed') = (error IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS studio_brand_owner ON studio_brand(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS studio_post (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user"(id),
  brand_id uuid NOT NULL,
  platform text NOT NULL CHECK(platform IN ('linkedin','instagram')),
  job text NOT NULL CHECK(job IN ('launch','case','hiring','sales','expertise','update')),
  idea text NOT NULL CHECK(length(idea) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','questions_ready','generating','variants_ready','text_final','rendering','ready','failed')),
  questions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(questions) = 'array'),
  answers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(answers) = 'array'),
  angles jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(angles) = 'array'),
  chosen_variant_id uuid,
  final_text text CHECK(final_text IS NULL OR length(final_text) <= 10000),
  slides jsonb CHECK(slides IS NULL OR jsonb_typeof(slides) = 'object'),
  error jsonb CHECK(error IS NULL OR jsonb_typeof(error) = 'object'),
  canned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, owner_id),
  FOREIGN KEY(brand_id, owner_id) REFERENCES studio_brand(id, owner_id),
  CHECK((status = 'failed') = (error IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS studio_post_owner ON studio_post(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS studio_post_brand ON studio_post(owner_id, brand_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS studio_variant (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  post_id uuid NOT NULL,
  position integer NOT NULL CHECK(position BETWEEN 0 AND 9),
  angle jsonb NOT NULL CHECK(jsonb_typeof(angle) = 'object'),
  draft jsonb NOT NULL CHECK(jsonb_typeof(draft) = 'object'),
  spans jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(spans) = 'array'),
  text text NOT NULL CHECK(length(text) <= 10000),
  canned boolean NOT NULL DEFAULT false,
  superseded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, owner_id),
  FOREIGN KEY(post_id, owner_id) REFERENCES studio_post(id, owner_id)
);
CREATE INDEX IF NOT EXISTS studio_variant_post ON studio_variant(owner_id, post_id, position) WHERE superseded_at IS NULL;

ALTER TABLE studio_post ADD CONSTRAINT studio_post_chosen_variant FOREIGN KEY(chosen_variant_id, owner_id) REFERENCES studio_variant(id, owner_id);

CREATE TABLE IF NOT EXISTS studio_asset (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user"(id),
  post_id uuid,
  brand_id uuid,
  kind text NOT NULL CHECK(kind IN ('slide','export','logo','illustration','image')),
  content_type text NOT NULL CHECK(content_type IN ('image/png','image/jpeg','image/webp','image/svg+xml','application/pdf','application/zip','text/plain; charset=utf-8')),
  storage_key text NOT NULL UNIQUE CHECK(storage_key ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(png|jpg|webp|svg|pdf|zip|txt)$'),
  size_bytes bigint NOT NULL CHECK(size_bytes > 0),
  sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  meta jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(meta) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(post_id, owner_id) REFERENCES studio_post(id, owner_id),
  FOREIGN KEY(brand_id, owner_id) REFERENCES studio_brand(id, owner_id),
  CHECK(post_id IS NOT NULL OR brand_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS studio_asset_post ON studio_asset(owner_id, post_id, created_at) WHERE post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS studio_asset_brand ON studio_asset(owner_id, brand_id, created_at) WHERE brand_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS studio_event (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user"(id),
  post_id uuid,
  brand_id uuid,
  type text NOT NULL CHECK(type ~ '^[a-z][a-z_]{0,59}$'),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(post_id, owner_id) REFERENCES studio_post(id, owner_id),
  FOREIGN KEY(brand_id, owner_id) REFERENCES studio_brand(id, owner_id)
);
CREATE INDEX IF NOT EXISTS studio_event_owner ON studio_event(owner_id, created_at);
CREATE INDEX IF NOT EXISTS studio_event_post ON studio_event(owner_id, post_id, created_at) WHERE post_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS studio_spend (
  id uuid PRIMARY KEY,
  owner_id text REFERENCES "user"(id),
  post_id uuid REFERENCES studio_post(id),
  brand_id uuid REFERENCES studio_brand(id),
  step text NOT NULL CHECK(step ~ '^[a-z][a-z0-9_:. -]{0,79}$'),
  model text NOT NULL CHECK(length(model) BETWEEN 1 AND 80),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','settled','failed','unknown')),
  worst_case_micros bigint NOT NULL CHECK(worst_case_micros >= 0),
  cost_micros bigint NOT NULL DEFAULT 0 CHECK(cost_micros >= 0),
  input_tokens integer NOT NULL DEFAULT 0 CHECK(input_tokens >= 0),
  cached_tokens integer NOT NULL DEFAULT 0 CHECK(cached_tokens >= 0),
  cache_write_tokens integer NOT NULL DEFAULT 0 CHECK(cache_write_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK(output_tokens >= 0),
  reasoning_tokens integer NOT NULL DEFAULT 0 CHECK(reasoning_tokens >= 0),
  http_status integer,
  response_id text CHECK(response_id IS NULL OR length(response_id) <= 200),
  note text NOT NULL DEFAULT '' CHECK(length(note) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  CHECK((status = 'pending') = (settled_at IS NULL)),
  CHECK(status <> 'unknown' OR cost_micros = worst_case_micros)
);
CREATE INDEX IF NOT EXISTS studio_spend_owner ON studio_spend(owner_id, created_at DESC);

CREATE OR REPLACE FUNCTION studio_spend_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'pending'
    OR (to_jsonb(NEW) - ARRAY['status','cost_micros','input_tokens','cached_tokens','cache_write_tokens','output_tokens','reasoning_tokens','http_status','response_id','note','settled_at'])
       IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','cost_micros','input_tokens','cached_tokens','cache_write_tokens','output_tokens','reasoning_tokens','http_status','response_id','note','settled_at']) THEN
    RAISE EXCEPTION 'Studio spend records are append-only; only a pending call can be settled once';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS studio_spend_append_only_trigger ON studio_spend;
CREATE TRIGGER studio_spend_append_only_trigger BEFORE UPDATE OR DELETE ON studio_spend FOR EACH ROW EXECUTE FUNCTION studio_spend_append_only();

CREATE OR REPLACE FUNCTION studio_event_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Studio events are append-only';
END $$;
DROP TRIGGER IF EXISTS studio_event_append_only_trigger ON studio_event;
CREATE TRIGGER studio_event_append_only_trigger BEFORE UPDATE OR DELETE ON studio_event FOR EACH ROW EXECUTE FUNCTION studio_event_append_only();
