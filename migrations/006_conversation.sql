-- The conversation about a post, from the first message on. A row is changed only to settle its card.
CREATE TABLE studio_message (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  post_id uuid NOT NULL,
  position bigint GENERATED ALWAYS AS IDENTITY,
  author text NOT NULL CHECK(author IN ('owner','kely')),
  text text NOT NULL CHECK(length(text) <= 4000),
  asset_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(asset_ids) = 'array'),
  -- For an owner's message: the slide on screen and the card it answers.
  context jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(context) = 'object'),
  -- For Kely's message: what the owner can press.
  card jsonb CHECK(card IS NULL OR jsonb_typeof(card) = 'object'),
  -- An owner's message is open until Kely has dealt with it.
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, owner_id),
  FOREIGN KEY(post_id, owner_id) REFERENCES studio_post(id, owner_id)
);
CREATE INDEX studio_message_post ON studio_message(owner_id, post_id, position);

-- Pages Kely opened for a business or one post, with the dated things they say: prices, terms, offers, news.
CREATE TABLE studio_source (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  brand_id uuid NOT NULL,
  post_id uuid,
  url text NOT NULL CHECK(length(url) <= 2000),
  title text NOT NULL DEFAULT '' CHECK(length(title) <= 300),
  opened boolean NOT NULL,
  things jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(things) = 'array'),
  checked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, owner_id),
  FOREIGN KEY(brand_id, owner_id) REFERENCES studio_brand(id, owner_id),
  FOREIGN KEY(post_id, owner_id) REFERENCES studio_post(id, owner_id)
);
CREATE INDEX studio_source_brand ON studio_source(owner_id, brand_id, checked_at DESC);
CREATE INDEX studio_source_post ON studio_source(owner_id, post_id, checked_at DESC);

ALTER TABLE studio_post
  -- Set while Kely is working on an answer; a stale one is taken over.
  ADD COLUMN turn_id uuid,
  ADD COLUMN turn_at timestamptz,
  -- The post this one was made from for another network.
  ADD COLUMN version_of uuid,
  ADD CONSTRAINT studio_post_version_of FOREIGN KEY(version_of, owner_id) REFERENCES studio_post(id, owner_id);
