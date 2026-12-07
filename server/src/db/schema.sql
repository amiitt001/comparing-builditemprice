-- BuildPrice schema (PostgreSQL 14+)
-- Safe to run repeatedly: every object is guarded with IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  name          text NOT NULL,
  email         text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('contractor', 'supplier', 'admin')),
  phone         text,
  city          text,
  company_name  text,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

-- Session invalidation (additive migration for databases created before it).
-- Every token embeds the user's session_version; incrementing the column on
-- logout or a password change instantly revokes all outstanding tokens.
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;

-- First-run administrator bootstrap (additive migration). The bootstrap script
-- creates an admin with a randomly generated one-time password and sets this
-- flag. Admin routes stay locked until the password is changed from /account.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

-- Google sign-in (additive migration). `google_sub` stores the stable Google
-- subject ("sub") claim that identifies the account at Google. It is nullable so
-- email/password users are unaffected, and unique so one Google identity maps to
-- exactly one BuildPrice account. The partial index ignores NULLs (multiple
-- password-only users are fine) and lets the lookup by subject use an index.
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub text;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_idx ON users (google_sub) WHERE google_sub IS NOT NULL;

-- Phone verification (additive migration). `phone` already exists (nullable);
-- `phone_verified_at` records when the number was last confirmed through Twilio
-- Verify and stays NULL until then. A NULL timestamp is the single source of
-- truth for "not verified" — the client is never trusted for this. Existing rows
-- keep NULL so nobody is marked verified by running this migration.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;

-- OTP request metadata. Twilio Verify generates and holds the actual 6-digit
-- code, so no plaintext or hashed OTP is ever stored here. This table keeps the
-- non-sensitive lifecycle state needed to enforce BuildPrice's own policy across
-- every API instance: when a code was sent, how many times it was tried, and
-- whether it has already been consumed. One active request per account+number.
CREATE TABLE IF NOT EXISTS phone_otp_requests (
  id          serial PRIMARY KEY,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone       text NOT NULL,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  attempts    integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  verified_at timestamptz,
  UNIQUE (user_id, phone)
);

CREATE INDEX IF NOT EXISTS phone_otp_requests_user_sent_idx
  ON phone_otp_requests (user_id, sent_at);
CREATE INDEX IF NOT EXISTS phone_otp_requests_phone_sent_idx
  ON phone_otp_requests (phone, sent_at);

-- One row per provider send. The active request above is upserted on resend, so
-- a separate append-only log is needed for a real rolling hourly send cap.
CREATE TABLE IF NOT EXISTS phone_otp_send_log (
  id      serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone   text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS phone_otp_send_log_user_sent_idx
  ON phone_otp_send_log (user_id, sent_at);
CREATE INDEX IF NOT EXISTS phone_otp_send_log_phone_sent_idx
  ON phone_otp_send_log (phone, sent_at);

CREATE TABLE IF NOT EXISTS suppliers (
  id                  serial PRIMARY KEY,
  user_id             integer UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  company_name        text NOT NULL,
  description         text,
  address             text,
  city                text NOT NULL,
  state               text NOT NULL,
  pincode             text,
  phone               text,
  email               text,
  website             text,
  category            text NOT NULL,
  gstin               text,
  lat                 double precision,
  lng                 double precision,
  coords_verified     boolean NOT NULL DEFAULT false,
  location_updated_at timestamptz,
  rating              numeric(2, 1) NOT NULL DEFAULT 4.5,
  review_count        integer NOT NULL DEFAULT 0,
  verified            boolean NOT NULL DEFAULT false,
  verified_at         timestamptz,
  years_in_business   integer NOT NULL DEFAULT 5,
  delivery_radius_km  integer NOT NULL DEFAULT 25,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS suppliers_city_idx ON suppliers (city);
CREATE INDEX IF NOT EXISTS suppliers_category_idx ON suppliers (category);

-- Additive location migration for databases created before smart location
-- support. The CREATE TABLE above is a no-op on an existing table, so these
-- statements (all idempotent) bring older databases up to the same shape.
-- Coordinates are nullable so a supplier can exist without a confirmed
-- location, and only rows with coords_verified = true appear in distance
-- based searches.
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS coords_verified boolean NOT NULL DEFAULT false;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS location_updated_at timestamptz;
ALTER TABLE suppliers ALTER COLUMN lat DROP NOT NULL;
ALTER TABLE suppliers ALTER COLUMN lng DROP NOT NULL;

CREATE TABLE IF NOT EXISTS materials (
  id             serial PRIMARY KEY,
  name           text NOT NULL,
  slug           text NOT NULL UNIQUE,
  category       text NOT NULL,
  brand          text,
  unit           text NOT NULL,
  unit_note      text,
  specification  text,
  description    text,
  accent         text NOT NULL DEFAULT 'steel',
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS materials_category_idx ON materials (category);

CREATE TABLE IF NOT EXISTS listings (
  id                  serial PRIMARY KEY,
  supplier_id         integer NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  material_id         integer NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  price               numeric(12, 2) NOT NULL CHECK (price > 0),
  stock_status        text NOT NULL DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock', 'low_stock', 'out_of_stock')),
  min_order_qty       integer NOT NULL DEFAULT 1,
  delivery_available  boolean NOT NULL DEFAULT true,
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, material_id)
);

CREATE INDEX IF NOT EXISTS listings_material_idx ON listings (material_id);
CREATE INDEX IF NOT EXISTS listings_supplier_idx ON listings (supplier_id);

CREATE TABLE IF NOT EXISTS price_history (
  id           bigserial PRIMARY KEY,
  listing_id   integer NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  price        numeric(12, 2) NOT NULL CHECK (price > 0),
  recorded_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS price_history_listing_idx ON price_history (listing_id, recorded_at);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  supplier_id  integer NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS inquiries (
  id             serial PRIMARY KEY,
  material_id    integer REFERENCES materials(id) ON DELETE SET NULL,
  supplier_id    integer NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  user_id        integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quantity       integer,
  message        text NOT NULL,
  contact_phone  text,
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'responded', 'closed')),
  response       text,
  responded_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inquiries_supplier_idx ON inquiries (supplier_id);
CREATE INDEX IF NOT EXISTS inquiries_user_idx ON inquiries (user_id);

CREATE TABLE IF NOT EXISTS comparisons (
  id           bigserial PRIMARY KEY,
  user_id      integer REFERENCES users(id) ON DELETE SET NULL,
  material_id  integer REFERENCES materials(id) ON DELETE CASCADE,
  city         text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS comparisons_created_idx ON comparisons (created_at);
