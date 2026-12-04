-- Vendors (admin-only back office).
--
--   vendors            one row per supplier, with the company name and the
--                      purchasing email that vendor drafts are addressed to.
--   products.vendor_id owner of the listing. NULL = GlycoDepot (admin).
--                      Every product that existed before this migration stays
--                      NULL; new supplier listings are assigned a vendor.
--
-- Vendors have no login. When a quote request or a paid order contains a
-- vendor's products, the sales payload carries a ready-to-send draft email to
-- that vendor, and the CRM webhook delivers it so the CRM automation sends it.
--
-- products.vendor (free text) is kept: it is the supplier label used by the
-- XLSX import/export, not the ownership link.
--
-- Idempotent. The same statements run lazily from lib/vendors/schema.ts, so a
-- deploy works before this file is applied.

BEGIN;

CREATE TABLE IF NOT EXISTS vendors (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  legal_name text,
  contact_name text,
  contact_email text,
  cc_emails text,
  phone text,
  website text,
  country text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Columns added after the first version of the table.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cc_emails text;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS vendor_id text REFERENCES vendors(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS products_vendor_idx ON products(vendor_id);

INSERT INTO vendors (id, slug, name, legal_name, website, country)
VALUES ('vnd_glyconovo', 'glyconovo', 'GlycoNovo', 'GlycoNovo Technologies Co., Ltd.',
        'http://www.glyconovo.com', 'China')
ON CONFLICT (id) DO NOTHING;

COMMIT;
