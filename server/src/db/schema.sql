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
  lat                 double precision NOT NULL,
  lng                 double precision NOT NULL,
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
