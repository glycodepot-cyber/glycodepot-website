-- Multivendor back office.
--
-- A vendor owns product listings for back-office management only: the
-- storefront does not change and still sells everything as GlycoDepot.
--
--   vendors          one row per supplier (e.g. GlycoNovo Technologies)
--   vendor_users     sign-in emails allowed into that vendor's dashboard
--                    (/vendor). Sign-in itself is Clerk, same as admin.
--   products.vendor_id
--                    owner of the listing. NULL = GlycoDepot (admin-owned).
--                    Every product that existed before this migration stays
--                    NULL; new supplier listings are assigned a vendor.
--
-- products.vendor (free text) is kept as-is: it is the supplier label used by
-- the XLSX import/export and is not the ownership link.
--
-- Idempotent. The same statements also run lazily from
-- lib/vendors/schema.ts, so a deploy works before this file is applied.

BEGIN;

CREATE TABLE IF NOT EXISTS vendors (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  legal_name text,
  contact_name text,
  contact_email text,
  phone text,
  website text,
  country text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vendor_users (
  email text PRIMARY KEY,
  vendor_id text NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vendor_users_vendor_idx ON vendor_users(vendor_id);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS vendor_id text REFERENCES vendors(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS vendor_updated_at timestamptz;

CREATE INDEX IF NOT EXISTS products_vendor_idx ON products(vendor_id);

INSERT INTO vendors (id, slug, name, legal_name, website, country)
VALUES ('vnd_glyconovo', 'glyconovo', 'GlycoNovo', 'GlycoNovo Technologies Co., Ltd.',
        'http://www.glyconovo.com', 'China')
ON CONFLICT (id) DO NOTHING;

COMMIT;
