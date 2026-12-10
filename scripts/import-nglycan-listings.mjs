#!/usr/bin/env node
/**
 * Put the N-glycan standards on the storefront under the names customers use.
 *
 * Two things happen, in this order:
 *
 *  1. A listing we already carry for a structure (its description names the
 *     GlyTouCan accession) is renamed from its house code to the common name —
 *     `N-Glycan-CG-N6000` becomes `G0F N-glycan (FA2, G80858MF)` — and gains the
 *     form options (Asn, 2-AB, APTS …) as variants. This runs once, is recorded
 *     in catalog_imports, and only touches a listing whose name does not already
 *     carry the common name, so a later edit in /admin/products wins.
 *  2. A structure we do not carry is created: one active quote-only listing,
 *     with a variant per form and pack, and the branded card as its image.
 *
 * Safety rules, the same as every other catalogue fill:
 *  - Listings are keyed by id; an existing row is never overwritten.
 *  - Without DATABASE_URL it logs and exits 0: a catalogue fill must never fail
 *    a deployment.
 *
 * Usage:
 *   DATABASE_URL=postgres://… node scripts/import-nglycan-listings.mjs
 *   node scripts/import-nglycan-listings.mjs --dry-run
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { CATEGORY_SLUG, LISTINGS, FREE_REDUCING } from "./nglycan-listings.mjs";
import { slugify } from "./synvenio-listings.mjs";

const log = (...args) => console.log("[nglycan-listings]", ...args);

const describe = (error) =>
  `${error && typeof error === "object" && "code" in error ? `${String(error.code)} ` : ""}` +
  `${error instanceof Error ? error.message : String(error)}`;

export const VENDOR = {
  id: "vnd_glytech",
  slug: "glytech",
  name: "GlyTech",
  legalName: "GlyTech, Inc.",
  website: "https://www.glytech-inc.com",
  country: "Japan",
  notes:
    "Supplies the N-glycan standards listed with a GlyTouCan accession. Its catalogue " +
    "numbers and pack sizes are held against the listings it supplies; its prices are " +
    "not published, so every listing is quote-only.",
};

const RENAME_RUN = "nglycan-standard-names-2026-12-10";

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
  await sql`INSERT INTO vendors (id, slug, name, legal_name, website, country, notes)
    VALUES (${VENDOR.id}, ${VENDOR.slug}, ${VENDOR.name}, ${VENDOR.legalName},
            ${VENDOR.website}, ${VENDOR.country}, ${VENDOR.notes})
    ON CONFLICT (id) DO NOTHING`;
  await sql`UPDATE vendors SET
      website = COALESCE(NULLIF(website, ''), ${VENDOR.website}),
      legal_name = COALESCE(NULLIF(legal_name, ''), ${VENDOR.legalName}),
      country = COALESCE(NULLIF(country, ''), ${VENDOR.country}),
      updated_at = now()
    WHERE id = ${VENDOR.id}`;
}

/** The category the standards sit in; created only when the storefront lacks it. */
export async function ensureCategory(sql) {
  await sql`CREATE TABLE IF NOT EXISTS categories (
    id text PRIMARY KEY,
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    description text,
    parent_id text REFERENCES categories(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`INSERT INTO categories (id, slug, name, description)
    VALUES (${`cat_${CATEGORY_SLUG.replace(/-/g, "_")}`}, ${CATEGORY_SLUG}, ${"N-Glycans"},
            ${"Defined N-glycan standards, free reducing or derivatised, supplied to order with a lot-specific CoA."})
    ON CONFLICT (slug) DO NOTHING`;
  const rows = await sql`SELECT id FROM categories WHERE slug = ${CATEGORY_SLUG} LIMIT 1`;
  return rows.length ? String(rows[0].id) : null;
}

async function addVariants(sql, productId, labels) {
  let added = 0;
  for (const label of labels) {
    const variantId = `${productId}_${slugify(label) || "pack"}`;
    const rows = await sql`INSERT INTO product_variants
        (id, product_id, sku, name, price_cents, stock_quantity, is_active)
      VALUES (${variantId}, ${productId}, ${null}, ${label}, ${null}, ${0}, ${true})
      ON CONFLICT (id) DO NOTHING
      RETURNING id`;
    added += rows.length;
  }
  return added;
}

/**
 * One-shot rename: the structures we already list under a house code take the
 * common name, so G0F is findable. The first row per accession is the one
 * renamed; any duplicate row of the same structure is left as it is.
 */
export async function renameExisting(sql) {
  const done = await sql`SELECT 1 FROM catalog_imports WHERE source_filename = ${RENAME_RUN} LIMIT 1`;
  if (done.length) return { renamed: 0, variants: 0 };

  let renamed = 0;
  let variants = 0;
  for (const listing of LISTINGS) {
    if (!listing.gtc) continue;
    // Only the N-Glycans shelf: the bulk-supply shelf lists the same structures
    // at kilogram scale and keeps its own names.
    const rows = await sql`SELECT p.id, p.name FROM products p
        JOIN product_categories pc ON pc.product_id = p.id
        JOIN categories c ON c.id = pc.category_id
        WHERE c.slug = ${CATEGORY_SLUG} AND p.description LIKE ${`%${listing.gtc}%`}
        ORDER BY p.id LIMIT 1`;
    if (!rows.length) continue;
    const row = rows[0];
    if (String(row.name ?? "").startsWith(listing.common)) continue;

    await sql`UPDATE products SET
        name = ${listing.name},
        seo_title = ${listing.seoTitle},
        vendor_id = COALESCE(vendor_id, ${VENDOR.id}),
        attributes = COALESCE(attributes, '{}'::jsonb) || ${JSON.stringify({
          GlyTouCan: listing.gtc,
          "Alternative names": listing.attributes["Alternative names"],
          "supplier catalog number": listing.attributes["supplier catalog number"],
        })}::jsonb,
        updated_at = now()
      WHERE id = ${row.id}`;
    renamed += 1;
    variants += await addVariants(
      sql,
      row.id,
      listing.variantLabels.filter((label) => !label.startsWith(FREE_REDUCING)),
    );
  }

  if (renamed) {
    await sql`INSERT INTO catalog_imports (source_filename, source_sha256, imported_products, notes)
      VALUES (${RENAME_RUN}, ${"one-shot"}, ${renamed}, ${JSON.stringify({ renamed, variants })}::jsonb)`;
  }
  return { renamed, variants };
}

export async function runImport(sql, { dryRun = false } = {}) {
  const withGtc = LISTINGS.filter((listing) => listing.gtc).length;
  log(`${LISTINGS.length} standards (${withGtc} with a GlyTouCan accession)`);

  if (dryRun) {
    for (const listing of LISTINGS) {
      log(
        `${listing.id} · ${listing.name} · /products/${listing.categorySlug}/${listing.slug} · ` +
          `${listing.variantLabels.length} options`,
      );
    }
    log("dry run: nothing written");
    return { dryRun: true, standards: LISTINGS.length };
  }

  await ensureVendor(sql);
  const categoryId = await ensureCategory(sql);
  if (!categoryId) log("WARNING the n-glycans category is missing; those listings get no category link");

  const renamed = await renameExisting(sql);
  if (renamed.renamed) {
    log(`renamed ${renamed.renamed} existing listings, added ${renamed.variants} form options`);
  }

  const existingSlugs = new Set((await sql`SELECT slug FROM products`).map((row) => String(row.slug)));
  const report = { created: 0, kept: 0, variants: 0, images: 0, links: 0, failed: [] };

  for (const listing of LISTINGS) {
    try {
      const byId = await sql`SELECT id FROM products WHERE id = ${listing.id} LIMIT 1`;
      if (byId.length) {
        report.kept += 1;
        continue;
      }

      // Already listed under a house code: the rename run has named it.
      const byAccession = listing.gtc
        ? await sql`SELECT p.id FROM products p
            JOIN product_categories pc ON pc.product_id = p.id
            JOIN categories c ON c.id = pc.category_id
            WHERE c.slug = ${CATEGORY_SLUG} AND p.description LIKE ${`%${listing.gtc}%`}
            LIMIT 1`
        : [];
      if (byAccession.length) {
        report.kept += 1;
        continue;
      }

      let slug = listing.slug;
      for (let suffix = 2; existingSlugs.has(slug); suffix += 1) {
        slug = `${listing.slug.slice(0, 86)}-${suffix}`;
      }
      existingSlugs.add(slug);

      const created = await sql`INSERT INTO products
          (id, slug, sku, name, short_description, description, primary_category_id, unit,
           price_cents, currency, stock_quantity, is_rfq, is_active, vendor, vendor_id, tags,
           attributes, seo_title, seo_description, focus_keyword)
        VALUES (${listing.id}, ${slug}, ${null}, ${listing.name},
                ${listing.shortDescription}, ${listing.description},
                ${categoryId}, ${null}, ${null}, ${"USD"},
                ${0}, ${true}, ${true},
                ${VENDOR.legalName}, ${VENDOR.id}, ARRAY[]::text[],
                ${JSON.stringify(listing.attributes)}::jsonb, ${listing.seoTitle},
                ${listing.seoDescription}, ${listing.focusKeyword})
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

      report.variants += await addVariants(sql, listing.id, listing.variantLabels);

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

  log(
    `created ${report.created}, already present ${report.kept}, ` +
      `${report.variants} form options, ${report.images} images, ${report.links} category links`,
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
    console.error("[nglycan-listings] import failed:", describe(error));
  });
}
