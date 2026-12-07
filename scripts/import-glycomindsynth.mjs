#!/usr/bin/env node
/**
 * Give the Glyco MindSynth listings their owner and their back-office prices.
 *
 * A large part of the storefront catalogue is the Glyco MindSynth carbohydrate
 * range: glycomindsynth.com/carbohydrate_compounds publishes the same compounds,
 * spelled with the anomer we lost in the old store export, together with a USD
 * list price for each pack size. scripts/match-glycomindsynth.mjs decides which
 * listing is which compound and writes the result to
 * lib/data/glycomindsynth-matches.json; this script applies it:
 *
 *   products.vendor_id / vendor   Glyco MindSynth, where the listing has no owner
 *   attributes["supplier price"]  the supplier's own USD figures per pack size
 *   attributes["supplier catalog number"]  its catalogue id, for ordering
 *
 * Both attributes are internal: lib/seo/product-text.ts filters them out of the
 * product page, and lib/vendors/requests.ts prints the price in the vendor
 * quote draft so a quote is checked against the supplier's list before it goes
 * out. Nothing here writes price_cents, so no customer ever sees a figure.
 *
 * Safety rules, the same as the other catalogue fills:
 *  - A listing owned by another vendor is never taken.
 *  - A supplier price already on file is never overwritten: the admin form is
 *    the editor, and a figure confirmed there survives every rebuild.
 *  - Without DATABASE_URL it logs and exits 0, so a catalogue fill can never
 *    fail a deployment.
 *
 * Usage:
 *   DATABASE_URL=postgres://… node scripts/import-glycomindsynth.mjs
 *   node scripts/import-glycomindsynth.mjs --dry-run
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MATCHES_PATH = path.join(ROOT, "lib", "data", "glycomindsynth-matches.json");
const CATALOG_PATH = path.join(ROOT, "lib", "data", "catalog.json");

const log = (...args) => console.log("[glycomindsynth-import]", ...args);

export const VENDOR = {
  id: "vnd_glyco_mindsynth",
  slug: "glyco-mindsynth",
  name: "Glyco MindSynth",
  legalName: "Glyco MindSynth Pvt Ltd",
  contactEmail: "sales@glycomindsynth.com",
  phone: "+91 9766 253 311",
  website: "https://glycomindsynth.com",
  country: "India",
  notes:
    "Manufacturer of the carbohydrate catalogue at glycomindsynth.com/carbohydrate_compounds. " +
    "Its catalogue numbers and USD list prices are held against the listings it supplies.",
};

const PRICE_ATTRIBUTE = "supplier price";
const CATALOG_NUMBER_ATTRIBUTE = "supplier catalog number";

const usd = (amount) => `$${Number(amount).toFixed(2)}`;

/** "$176.00 (1 g); $614.00 (5 g); inquire (100 g)" — the supplier's own list. */
export function supplierPriceLabel(packs) {
  return (Array.isArray(packs) ? packs : [])
    .filter((pack) => pack && pack.label)
    .map((pack) => `${pack.usd === null || pack.usd === undefined ? "inquire" : usd(pack.usd)} (${pack.label})`)
    .join("; ");
}

const describe = (error) =>
  `${error && typeof error === "object" && "code" in error ? `${String(error.code)} ` : ""}` +
  `${error instanceof Error ? error.message : String(error)}`;

export async function readMatches() {
  const payload = JSON.parse(await fs.readFile(MATCHES_PATH, "utf-8"));
  const products = payload.products && typeof payload.products === "object" ? payload.products : {};
  return Object.entries(products)
    .filter(([id, match]) => id && match && match.name)
    .map(([id, match]) => ({ id, ...match }));
}

export async function ensureVendor(sql) {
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
    status text NOT NULL DEFAULT 'active',
    notes text,
    code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`ALTER TABLE products
    ADD COLUMN IF NOT EXISTS vendor_id text REFERENCES vendors(id) ON DELETE SET NULL`;
  await sql`INSERT INTO vendors
      (id, slug, name, legal_name, contact_email, phone, website, country, notes)
    VALUES (${VENDOR.id}, ${VENDOR.slug}, ${VENDOR.name}, ${VENDOR.legalName}, ${VENDOR.contactEmail},
            ${VENDOR.phone}, ${VENDOR.website}, ${VENDOR.country}, ${VENDOR.notes})
    ON CONFLICT (id) DO NOTHING`;
  // Only empty fields are filled: a correction made in /admin/vendors wins.
  await sql`UPDATE vendors SET
      phone = COALESCE(NULLIF(phone, ''), ${VENDOR.phone}),
      website = COALESCE(NULLIF(website, ''), ${VENDOR.website}),
      contact_email = COALESCE(NULLIF(contact_email, ''), ${VENDOR.contactEmail}),
      legal_name = COALESCE(NULLIF(legal_name, ''), ${VENDOR.legalName}),
      country = COALESCE(NULLIF(country, ''), ${VENDOR.country}),
      updated_at = now()
    WHERE id = ${VENDOR.id}`;
}

/**
 * Apply the matches through any tagged-template SQL function (the Neon driver
 * at build time), so the whole fill can be replayed without a database.
 */
export async function runImport(sql, { dryRun = false } = {}) {
  const matches = await readMatches();
  log(`${matches.length} matched listings`);

  if (dryRun) {
    for (const match of matches.slice(0, 5)) {
      log(`${match.id} · ${match.name} · CAS ${match.cas || "none"} · ${supplierPriceLabel(match.packs)}`);
    }
    log("dry run: nothing written");
    return { dryRun: true, matches: matches.length };
  }

  await ensureVendor(sql);

  const report = { owned: 0, alreadyOwned: 0, priced: 0, priceKept: 0, failed: [] };
  for (const match of matches) {
    try {
      const owned = await sql`UPDATE products SET
          vendor_id = ${VENDOR.id}, vendor = ${VENDOR.legalName}, updated_at = now()
        WHERE id = ${match.id} AND (vendor_id IS NULL OR vendor_id = ${VENDOR.id})
        RETURNING id`;
      if (owned.length) report.owned += 1;
      else report.alreadyOwned += 1;

      const price = supplierPriceLabel(match.packs);
      const attributes = {
        ...(price ? { [PRICE_ATTRIBUTE]: price } : {}),
        ...(match.catalogNumber ? { [CATALOG_NUMBER_ATTRIBUTE]: String(match.catalogNumber) } : {}),
      };
      if (!Object.keys(attributes).length) continue;
      const priced = await sql`UPDATE products SET
          attributes = COALESCE(attributes, '{}'::jsonb) || ${JSON.stringify(attributes)}::jsonb,
          updated_at = now()
        WHERE id = ${match.id}
          AND (COALESCE(attributes, '{}'::jsonb) -> ${PRICE_ATTRIBUTE}) IS NULL
        RETURNING id`;
      if (priced.length) report.priced += 1;
      else report.priceKept += 1;
    } catch (error) {
      report.failed.push(`${match.id}: ${describe(error)}`);
    }
  }

  log(
    `${report.owned} listing(s) assigned to ${VENDOR.name}` +
      (report.alreadyOwned ? `, ${report.alreadyOwned} already owned elsewhere or by it` : "") +
      `; ${report.priced} given the supplier price` +
      (report.priceKept ? `, ${report.priceKept} kept the price already on file` : ""),
  );
  for (const failure of report.failed.slice(0, 10)) log(`FAILED ${failure}`);
  return report;
}

/**
 * The static snapshot is what a deployment reads when DATABASE_URL is absent,
 * so the same two attributes go there. Written only where absent, for the same
 * reason as above.
 */
export async function patchCatalog(matches) {
  const payload = JSON.parse(await fs.readFile(CATALOG_PATH, "utf-8"));
  const products = Array.isArray(payload.products) ? payload.products : [];
  const byId = new Map(matches.map((match) => [match.id, match]));
  let touched = 0;

  for (const product of products) {
    const match = byId.get(product.id);
    if (!match) continue;
    const attributes = product.attributes && typeof product.attributes === "object" ? product.attributes : {};
    if (attributes[PRICE_ATTRIBUTE]) continue;
    const price = supplierPriceLabel(match.packs);
    if (!price) continue;
    product.attributes = {
      ...attributes,
      [PRICE_ATTRIBUTE]: price,
      ...(match.catalogNumber ? { [CATALOG_NUMBER_ATTRIBUTE]: String(match.catalogNumber) } : {}),
    };
    touched += 1;
  }

  if (touched) {
    // Match the prebake's compact write so the diff stays a diff.
    await fs.writeFile(CATALOG_PATH, JSON.stringify(payload));
  }
  log(`catalog: ${touched} listing(s) carry the supplier price`);
  return touched;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  if (dryRun || !process.env.DATABASE_URL) {
    await runImport(null, { dryRun: true });
    if (!dryRun) log("DATABASE_URL is not set — skipping (nothing was written)");
    return;
  }
  const matches = await readMatches();
  const { neon } = await import("@neondatabase/serverless");
  await runImport(neon(process.env.DATABASE_URL));
  await patchCatalog(matches);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // Never fail the build over a catalogue fill; the log is the alert.
    console.error("[glycomindsynth-import] import failed:", describe(error));
  });
}
