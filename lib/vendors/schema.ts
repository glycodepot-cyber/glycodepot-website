import "server-only";

import { getDb } from "@/lib/db";

/**
 * Creates the vendor tables and products.vendor_id if they are missing.
 * Mirrors db/migrations/0006_vendors.sql so the feature works on a database
 * where that file has not been applied yet. Runs once per server instance.
 */
let ready: Promise<void> | null = null;

async function createSchema(): Promise<void> {
  const sql = getDb();
  // ALTER TABLE locks products even when nothing changes, so check first and
  // only run DDL on a database that is actually missing the vendor schema.
  const [state] = await sql`SELECT to_regclass('public.vendor_users') IS NOT NULL AS has_users,
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'vendor_updated_at') AS has_column`;
  if (state?.has_users && state?.has_column) return;
  await sql`CREATE TABLE IF NOT EXISTS vendors (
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
  )`;
  await sql`CREATE TABLE IF NOT EXISTS vendor_users (
    email text PRIMARY KEY,
    vendor_id text NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    name text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS vendor_users_vendor_idx ON vendor_users(vendor_id)`;
  await sql`ALTER TABLE products
    ADD COLUMN IF NOT EXISTS vendor_id text REFERENCES vendors(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS vendor_updated_at timestamptz`;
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
