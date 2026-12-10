#!/usr/bin/env node
/**
 * Add the Ruixi Biotech UDP-sugars the storefront does not carry yet.
 *
 * www.ruixibiotech.com/product lists a family of nucleotide sugars. Five of
 * them were not on the catalogue: UDP-mannose, UDP-fucose, UDP-glucosamine,
 * UDP-6-biotinyl-GlcNAc and UDP-2-allyl-GlcNAc. scripts/ruixi-listings.mjs
 * holds their data and their copy; this script writes them:
 *
 *   products           one active quote-only listing, id `rxi_<catalogue number>`
 *   product_variants   one per pack size, with no storefront price
 *   product_images     the branded card, then the structure drawing when one exists
 *   product_categories a link to the sugar-nucleotides category
 *   vendors            the vendor record the listing is owned by
 *
 * One more thing runs once: the first build wrote its own About copy, and the
 * listings now use the Glyco MindSynth template, so that copy is rewritten once
 * (recorded in catalog_imports). A later edit made in /admin/products wins.
 *
 * Prices stay back-office. The published USD figures go into the internal
 * "supplier price" attribute, which lib/seo/product-text.ts filters out of the
 * page and lib/vendors/requests.ts reads when it drafts an enquiry; price_cents
 * stays NULL, so no customer-facing surface shows a figure.
 *
 * Safety rules, the same as every other catalogue fill:
 *  - Listings are keyed by id; an existing row is never updated, because the
 *    admin form is the editor.
 *  - Without DATABASE_URL it logs and exits 0: a catalogue fill must never fail
 *    a deployment.
 *
 * Usage:
 *   DATABASE_URL=postgres://… node scripts/import-ruixi-listings.mjs
 *   node scripts/import-ruixi-listings.mjs --dry-run
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { CATEGORIES, LISTINGS } from "./ruixi-listings.mjs";

const log = (...args) => console.log("[ruixi-listings]", ...args);

export const VENDOR = {
  id: "vnd_ruixi",
  slug: "ruixi-biotech",
  name: "Ruixi Biotech",
  legalName: "Ruixi Biotech Co., Ltd.",
  // Published on the supplier's own site: the address its quotation desk reads
  // and the switchboard its number reaches.
  contactEmail: "sales@ruixibiotech.com",
  phone: "+86 29 8881 1435",
  website: "https://www.ruixibiotech.com",
  country: "China",
  notes:
    "Supplies nucleotide sugars (UDP-mannose, UDP-fucose, UDP-glucosamine and tagged " +
    "GlcNAc derivatives) from its product catalogue. Its catalogue numbers and USD " +
    "list prices are held against the listings it supplies.",
};

const COPY_REFRESH_RUN = "ruixi-listing-copy-2026-12-10";

const describe = (error) =>
  `${error && typeof error === "object" && "code" in error ? `${String(error.code)} ` : ""}` +
  `${error instanceof Error ? error.message : String(error)}`;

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
    VALUES (${VENDOR.id}, ${VENDOR.slug}, ${VENDOR.name}, ${VENDOR.legalName},
            ${VENDOR.contactEmail}, ${VENDOR.phone}, ${VENDOR.website},
            ${VENDOR.country}, ${VENDOR.notes})
    ON CONFLICT (id) DO NOTHING`;
  // Only empty fields are filled: a correction made in /admin/vendors wins.
  await sql`UPDATE vendors SET
      website = COALESCE(NULLIF(website, ''), ${VENDOR.website}),
      legal_name = COALESCE(NULLIF(legal_name, ''), ${VENDOR.legalName}),
      contact_email = COALESCE(NULLIF(contact_email, ''), ${VENDOR.contactEmail}),
      phone = COALESCE(NULLIF(phone, ''), ${VENDOR.phone}),
      country = COALESCE(NULLIF(country, ''), ${VENDOR.country}),
      updated_at = now()
    WHERE id = ${VENDOR.id}`;
  // The record was first written as "Ruixi Biotech Inc."; the supplier's own
  // site writes Co., Ltd. Corrected once, and only where that old value is
  // still there, so a later edit in /admin/vendors stays.
  await sql`UPDATE vendors SET legal_name = ${VENDOR.legalName}, updated_at = now()
    WHERE id = ${VENDOR.id} AND legal_name = ${"Ruixi Biotech Inc."}`;
  await sql`UPDATE products SET vendor = ${VENDOR.legalName}
    WHERE vendor_id = ${VENDOR.id} AND vendor = ${"Ruixi Biotech Inc."}`;
}

/**
 * Every category a listing sits in. The existing ones are left as the admin made
 * them; `polysaccharides` is created when it is not there, under Glycobiology in
 * lib/content/category-groups.ts, because agarose, dextran sulfate and glucans
 * had no home.
 */
export async function ensureCategories(sql) {
  await sql`CREATE TABLE IF NOT EXISTS categories (
    id text PRIMARY KEY,
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    description text,
    parent_id text REFERENCES categories(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  const ids = new Map();
  for (const [slug, category] of Object.entries(CATEGORIES)) {
    const rows = await sql`INSERT INTO categories (id, slug, name, description)
      VALUES (${`cat_${slug.replace(/-/g, "_")}`}, ${slug}, ${category.name}, ${category.description ?? null})
      ON CONFLICT (slug) DO NOTHING
      RETURNING id`;
    if (rows.length) log(`created category ${slug}`);
  }
  const rows = await sql`SELECT id, slug FROM categories`;
  for (const row of rows) {
    if (row.slug in CATEGORIES) ids.set(String(row.slug), String(row.id));
  }
  return ids;
}

/**
 * The first build wrote its own About copy. The listings now follow the same
 * template as the Glyco MindSynth ones, so the customer-facing copy and the
 * attributes are rewritten once, and only on rows still carrying the first
 * version's opening line. The run is recorded in catalog_imports, so a later
 * edit made in /admin/products is never overwritten by a rebuild.
 */
export async function refreshListingCopy(sql) {
  const done = await sql`SELECT 1 FROM catalog_imports WHERE source_filename = ${COPY_REFRESH_RUN} LIMIT 1`;
  if (done.length) return 0;

  let updated = 0;
  for (const listing of LISTINGS) {
    // Only the copy this importer wrote first is replaced; a description already
    // edited in the admin form no longer carries that opening line and stays.
    const rows = await sql`UPDATE products SET
        short_description = ${listing.shortDescription},
        description = ${listing.description},
        seo_title = ${listing.seoTitle},
        seo_description = ${listing.seoDescription},
        focus_keyword = ${listing.focusKeyword},
        attributes = ${JSON.stringify(listing.attributes)}::jsonb,
        updated_at = now()
      WHERE id = ${listing.id} AND vendor_id = ${VENDOR.id}
        AND description LIKE ${'% is supplied to order by GlycoDepot for laboratory research.%'}
      RETURNING id`;
    updated += rows.length;
  }

  // Recorded only when something was rewritten, so a deployment that reaches a
  // database without these rows yet does not use the one run up.
  if (!updated) return 0;
  await sql`INSERT INTO catalog_imports (source_filename, source_sha256, imported_products, notes)
    VALUES (${COPY_REFRESH_RUN}, ${"one-shot"}, ${updated},
            ${JSON.stringify({ copyRefreshed: updated })}::jsonb)`;
  return updated;
}

/**
 * Apply the listings through any tagged-template SQL function (the Neon driver
 * at build time, PGlite in a replay test).
 */
export async function runImport(sql, { dryRun = false } = {}) {
  const listings = LISTINGS;
  log(
    `${listings.length} new listings ` +
      `(${listings.filter((listing) => listing.images.length > 1).length} with a structure drawing)`,
  );

  if (dryRun) {
    for (const listing of listings) {
      log(
        `${listing.id} · ${listing.name} · /products/${listing.categorySlug}/${listing.slug} · ` +
          `${listing.packs.length} packs · ${listing.images.length} images`,
      );
    }
    log("dry run: nothing written");
    return { dryRun: true, listings: listings.length };
  }

  await ensureVendor(sql);

  const categoryIds = await ensureCategories(sql);
  for (const slug of Object.keys(CATEGORIES)) {
    if (!categoryIds.has(slug)) log(`WARNING the ${slug} category is missing; those listings get no category link`);
  }

  const existingSlugs = new Set((await sql`SELECT slug FROM products`).map((row) => String(row.slug)));
  log(`${existingSlugs.size} existing slugs read`);

  const report = { created: 0, kept: 0, variants: 0, images: 0, links: 0, failed: [] };

  for (const listing of listings) {
    try {
      const categoryId = categoryIds.get(listing.categorySlug) ?? null;

      let slug = listing.slug;
      for (let suffix = 2; existingSlugs.has(slug); suffix += 1) {
        slug = `${listing.slug.slice(0, 76)}-${suffix}`;
      }
      existingSlugs.add(slug);

      const created = await sql`INSERT INTO products
          (id, slug, sku, name, short_description, description, primary_category_id, unit,
           price_cents, currency, stock_quantity, is_rfq, is_active, vendor, vendor_id, tags,
           attributes, seo_title, seo_description, focus_keyword)
        VALUES (${listing.id}, ${slug}, ${null}, ${listing.name},
                ${listing.shortDescription || null}, ${listing.description || null},
                ${categoryId}, ${null}, ${null}, ${"USD"},
                ${0}, ${true}, ${true},
                ${VENDOR.legalName}, ${VENDOR.id}, ARRAY[]::text[],
                ${JSON.stringify(listing.attributes)}::jsonb, ${listing.seoTitle},
                ${listing.seoDescription || null}, ${listing.focusKeyword || null})
        ON CONFLICT (id) DO NOTHING
        RETURNING id`;

      if (!created.length) {
        report.kept += 1;
        continue;
      }
      report.created += 1;

      if (categoryId) {
        const link = await sql`INSERT INTO product_categories (product_id, category_id)
          VALUES (${listing.id}, ${categoryId}) ON CONFLICT DO NOTHING RETURNING product_id`;
        report.links += link.length;
      }

      for (const [index, pack] of listing.packs.entries()) {
        const variantId =
          `${listing.id}_${String(pack.label).toLowerCase().replace(/[^a-z0-9]+/g, "") || `pack${index + 1}`}`;
        const variant = await sql`INSERT INTO product_variants
            (id, product_id, sku, name, price_cents, stock_quantity, is_active)
          VALUES (${variantId}, ${listing.id}, ${null}, ${pack.label}, ${null}, ${0}, ${true})
          ON CONFLICT (id) DO NOTHING
          RETURNING id`;
        report.variants += variant.length;
      }

      for (const [position, image] of listing.images.entries()) {
        const row = await sql`INSERT INTO product_images (product_id, src, alt, position)
          SELECT ${listing.id}, ${image.src}, ${image.alt}, ${position}
          WHERE NOT EXISTS (
            SELECT 1 FROM product_images WHERE product_id = ${listing.id} AND src = ${image.src}
          )
          RETURNING product_id`;
        report.images += row.length;
      }
    } catch (error) {
      report.failed.push(`${listing.id}: ${describe(error)}`);
    }
  }

  const refreshed = await refreshListingCopy(sql);
  if (refreshed) log(`copy refreshed on ${refreshed} listings`);

  log(
    `created ${report.created}, already present ${report.kept}, ` +
      `${report.variants} pack sizes, ${report.images} images, ${report.links} category links`,
  );
  for (const failure of report.failed.slice(0, 10)) log(`FAILED ${failure}`);
  return report;
}

async function main() {
  if (process.argv.includes("--dry-run")) {
    await runImport(null, { dryRun: true });
    return;
  }
  if (!process.env.DATABASE_URL) {
    log("DATABASE_URL is not set — skipping (nothing was written)");
    return;
  }
  const { neon } = await import("@neondatabase/serverless");
  await runImport(neon(process.env.DATABASE_URL));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // Never fail the build over a catalogue fill; the log is the alert.
    console.error("[ruixi-listings] import failed:", describe(error));
  });
}
