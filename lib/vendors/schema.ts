import "server-only";

import { getDb } from "@/lib/db";

/**
 * Creates the vendors table and products.vendor_id if they are missing.
 * Mirrors db/migrations/0006_vendors.sql so the feature works on a database
 * where that file has not been applied yet. Runs once per server instance.
 */
let ready: Promise<void> | null = null;

async function createSchema(): Promise<void> {
  const sql = getDb();
  // ALTER TABLE locks products even when nothing changes, so check first and
  // only run DDL on a database that is actually missing the vendor schema.
  // The check also covers columns added after the first version of the table
  // (an early preview build created vendors without cc_emails).
  const [state] = await sql`SELECT to_regclass('public.vendors') IS NOT NULL AS has_vendors,
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'vendor_id') AS has_column,
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'vendors' AND column_name = 'cc_emails') AS has_cc,
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'vendors' AND column_name = 'code') AS has_code`;
  if (state?.has_vendors && state?.has_column && state?.has_cc && state?.has_code) return;
  await sql`CREATE TABLE IF NOT EXISTS vendors (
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
    code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`ALTER TABLE vendors
    ADD COLUMN IF NOT EXISTS legal_name text,
    ADD COLUMN IF NOT EXISTS contact_name text,
    ADD COLUMN IF NOT EXISTS contact_email text,
    ADD COLUMN IF NOT EXISTS cc_emails text,
    ADD COLUMN IF NOT EXISTS phone text,
    ADD COLUMN IF NOT EXISTS website text,
    ADD COLUMN IF NOT EXISTS country text,
    ADD COLUMN IF NOT EXISTS notes text,
    ADD COLUMN IF NOT EXISTS code text`;
  await sql`ALTER TABLE products
    ADD COLUMN IF NOT EXISTS vendor_id text REFERENCES vendors(id) ON DELETE SET NULL`;
  await sql`CREATE INDEX IF NOT EXISTS products_vendor_idx ON products(vendor_id)`;
  await sql`INSERT INTO vendors (id, slug, name, legal_name, website, country)
    VALUES ('vnd_glyconovo', 'glyconovo', 'GlycoNovo', 'GlycoNovo Technologies Co., Ltd.',
            'http://www.glyconovo.com', 'China')
    ON CONFLICT (id) DO NOTHING`;
}

export function ensureVendorSchema(): Promise<void> {
  if (!ready) {
    // Two cold instances can race on CREATE ... IF NOT EXISTS and one may get a
    // duplicate-object error; the second attempt then finds everything in place.
    ready = createSchema()
      .catch(() => createSchema())
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  return ready;
}
