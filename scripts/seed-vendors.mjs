#!/usr/bin/env node
/**
 * Create the vendors listed in lib/data/vendors.json and hand them their listings.
 *
 * Vendors are normally created in /admin/vendors, but a vendor recorded there is
 * gone the moment the database is rebuilt (previews, a restored branch). This
 * runs from `prebuild` so the team's suppliers and their ownership links are
 * part of the repository instead of only living in one database.
 *
 * Rules:
 *  - A vendor that already exists is left as it is: the form is the editor, and
 *    this must not undo a correction made there. Only empty fields are filled.
 *  - A listing already owned by another vendor is never taken; only unowned
 *    listings, or ones this same vendor already holds, are assigned.
 *  - Without DATABASE_URL it logs and exits 0: a catalogue fill must never break
 *    a deployment.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST = path.join(ROOT, "lib", "data", "vendors.json");

const log = (...args) => console.log("[vendors]", ...args);

function describe(error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return `${code ? `${code} ` : ""}${error instanceof Error ? error.message : String(error)}`;
}

/**
 * Mirrors lib/vendors/schema.ts and db/migrations/0006/0007 so this works on a
 * database where those have not been applied yet.
 */
async function ensureSchema(sql) {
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
  await sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS code text`;
  await sql`ALTER TABLE products
    ADD COLUMN IF NOT EXISTS vendor_id text REFERENCES vendors(id) ON DELETE SET NULL`;
}

export async function seedVendors(sql) {
  const vendors = JSON.parse(await fs.readFile(MANIFEST, "utf-8"));
  await ensureSchema(sql);

  const report = { created: 0, updated: 0, assigned: 0, missingProducts: [] };

  for (const vendor of vendors) {
    const label = String(vendor.legalName ?? vendor.name);
    const created = await sql`INSERT INTO vendors
        (id, slug, name, legal_name, contact_email, website, country, code, notes)
      VALUES (${vendor.id}, ${vendor.slug}, ${vendor.name}, ${vendor.legalName ?? null},
              ${vendor.contactEmail ?? null}, ${vendor.website ?? null}, ${vendor.country ?? null},
              ${vendor.code ?? null}, ${vendor.notes ?? null})
      ON CONFLICT (id) DO NOTHING
      RETURNING id`;
    if (created.length) report.created += 1;

    // Fill only what is empty; anything typed in the admin wins.
    await sql`UPDATE vendors SET
        code = COALESCE(NULLIF(code, ''), ${vendor.code ?? null}),
        website = COALESCE(NULLIF(website, ''), ${vendor.website ?? null}),
        contact_email = COALESCE(NULLIF(contact_email, ''), ${vendor.contactEmail ?? null}),
        legal_name = COALESCE(NULLIF(legal_name, ''), ${vendor.legalName ?? null}),
        country = COALESCE(NULLIF(country, ''), ${vendor.country ?? null}),
        updated_at = now()
      WHERE id = ${vendor.id}`;

    const skus = vendor.productSkus ?? [];
    const ids = vendor.productIds ?? [];
    const products =
      skus.length || ids.length
        ? await sql`SELECT id FROM products
            WHERE sku = ANY(${skus}::text[]) OR id = ANY(${ids}::text[])`
        : [];
    if (!products.length) {
      report.missingProducts.push(vendor.id);
      continue;
    }
    const productIds = products.map((row) => String(row.id));
    const assigned = await sql`UPDATE products
        SET vendor_id = ${vendor.id}, vendor = ${label}, updated_at = now()
        WHERE id = ANY(${productIds}::text[])
          AND (vendor_id IS NULL OR vendor_id = ${vendor.id})
        RETURNING id`;
    report.assigned += assigned.length;
    report.updated += 1;
  }

  return report;
}

async function main() {
  const vendors = JSON.parse(await fs.readFile(MANIFEST, "utf-8"));
  log(`${vendors.length} vendors in the manifest`);
  if (!process.env.DATABASE_URL) {
    log("DATABASE_URL is not set — skipping (nothing was written)");
    return;
  }
  const { neon } = await import("@neondatabase/serverless");
  const report = await seedVendors(neon(process.env.DATABASE_URL));
  log(
    `created ${report.created}, synced ${report.updated}, assigned ${report.assigned} listings` +
      (report.missingProducts.length ? `, no listings found for ${report.missingProducts.join(", ")}` : ""),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // Never fail the build over a catalogue fill; the log is the alert.
    console.error("[vendors] seed failed:", describe(error));
  });
}
