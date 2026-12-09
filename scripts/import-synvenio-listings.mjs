#!/usr/bin/env node
/**
 * Add the Synvenio carbohydrate compounds the storefront does not carry yet.
 *
 * Synvenio publishes 51 products in its Carbohydrate section. scripts/scrape-synvenio.mjs
 * reads them, scripts/download-synvenio-structures.mjs fetches each structure
 * drawing, and scripts/synvenio-listings.mjs decides which rows are new. This
 * script writes them:
 *
 *   products           one active quote-only listing, slug carrying the CAS
 *   product_variants   one per pack size, with no storefront price
 *   product_images     the branded card, then the supplier's structure drawing
 *   product_categories a link to the storefront category the supplier files it under
 *   vendors            Synvenio as the listing owner
 *
 * Prices stay back-office. The supplier's EUR figures go into the internal
 * "supplier price" attribute, which lib/seo/product-text.ts filters out of the
 * page and lib/vendors/requests.ts reads when it drafts an enquiry; price_cents
 * stays NULL, so no customer-facing surface shows a figure.
 *
 * Safety rules, the same as every other catalogue fill:
 *  - Listings are keyed by supplier id (`syn_<id>`); an existing row is never
 *    updated, because the admin form is the editor.
 *  - Without DATABASE_URL it logs and exits 0: a catalogue fill must never fail
 *    a deployment.
 *
 * Usage:
 *   DATABASE_URL=postgres://… node scripts/import-synvenio-listings.mjs
 *   node scripts/import-synvenio-listings.mjs --dry-run
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CARD_SRC_PREFIX,
  buildListing,
  cardSrc,
  namesSupplier,
  readListings,
  readStructures,
} from "./synvenio-listings.mjs";

const log = (...args) => console.log("[synvenio-listings]", ...args);

export const VENDOR = {
  id: "vnd_synvenio",
  slug: "synvenio",
  name: "Synvenio",
  legalName: "Synvenio B.V.",
  contactEmail: "",
  phone: "",
  website: "https://synvenio.com",
  country: "Netherlands",
  notes:
    "Supplies the carbohydrate catalogue at synvenio.com/product-category/carbohydrates/ — " +
    "sialic acid, fucose and GlcNAc/GalNAc derivatives, HMOs, N- and O-glycans, glycolipids, " +
    "proteoglycans and metabolic-labelling reagents. Its catalogue numbers and EUR list prices " +
    "are held against the listings it supplies.",
};

/**
 * The storefront category the labelling reagents live in. Synvenio ships 21
 * azide, alkyne, TCO and biotin reagents and the catalogue has no home for them,
 * so this fill creates one: a top-level category under Glycochemistry.
 */
export const LABELLING_CATEGORY = {
  id: "cat_labelling_reagents",
  slug: "labelling-reagents",
  name: "Labelling reagents",
  description:
    "Azide-, alkyne-, TCO- and biotin-tagged sugars for metabolic labelling, click chemistry " +
    "and glycan detection: peracetylated ManNAc, GalNAc, GlcNAc and sialic acid analogues, their " +
    "6-azido and 9-azido derivatives, strained trans-cyclooctenes and biotin affinity tags. " +
    "Supplied to order for laboratory research with lot-specific documentation.",
};

const describe = (error) =>
  `${error && typeof error === "object" && "code" in error ? `${String(error.code)} ` : ""}` +
  `${error instanceof Error ? error.message : String(error)}`;

export async function ensureLabellingCategory(sql) {
  await sql`INSERT INTO categories (id, slug, name, description)
    VALUES (${LABELLING_CATEGORY.id}, ${LABELLING_CATEGORY.slug}, ${LABELLING_CATEGORY.name},
            ${LABELLING_CATEGORY.description})
    ON CONFLICT (id) DO NOTHING`;
  // The name and the slug are ours to keep in step; a description edited in the
  // admin form stays.
  await sql`UPDATE categories SET
      name = ${LABELLING_CATEGORY.name},
      updated_at = now()
    WHERE id = ${LABELLING_CATEGORY.id} AND name <> ${LABELLING_CATEGORY.name}`;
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
      (id, slug, name, legal_name, website, country, notes)
    VALUES (${VENDOR.id}, ${VENDOR.slug}, ${VENDOR.name}, ${VENDOR.legalName},
            ${VENDOR.website}, ${VENDOR.country}, ${VENDOR.notes})
    ON CONFLICT (id) DO NOTHING`;
  // Only empty fields are filled: a correction made in /admin/vendors wins.
  await sql`UPDATE vendors SET
      website = COALESCE(NULLIF(website, ''), ${VENDOR.website}),
      legal_name = COALESCE(NULLIF(legal_name, ''), ${VENDOR.legalName}),
      country = COALESCE(NULLIF(country, ''), ${VENDOR.country}),
      updated_at = now()
    WHERE id = ${VENDOR.id}`;
}

/**
 * Apply the listings through any tagged-template SQL function (the Neon driver
 * at build time, PGlite in a replay test).
 */
export async function runImport(sql, { dryRun = false } = {}) {
  const structures = await readStructures();
  const suppliers = await readListings();
  const listings = [];
  for (const supplier of suppliers) listings.push(await buildListing(supplier, structures));
  log(
    `${listings.length} new listings ` +
      `(${listings.filter((listing) => listing.image).length} with a structure drawing, ` +
      `${Object.keys(structures.chemistry).length} chemistry records on file)`,
  );

  if (dryRun) {
    for (const listing of listings.slice(0, 8)) {
      log(`${listing.id} · ${listing.name} · /${listing.categorySlug}/${listing.slug} · ${listing.packs.length} packs`);
    }
    log("dry run: nothing written");
    return { dryRun: true, listings: listings.length };
  }

  await ensureVendor(sql);
  await ensureLabellingCategory(sql);

  const categoryRows = await sql`SELECT id, slug FROM categories`;
  const categoryIdBySlug = new Map(categoryRows.map((row) => [String(row.slug), String(row.id)]));
  const existingSlugs = new Set((await sql`SELECT slug FROM products`).map((row) => String(row.slug)));
  log(`${categoryIdBySlug.size} categories and ${existingSlugs.size} existing slugs read`);

  // Copy inserted by an earlier build may still name the supplier. Only the
  // text is read here; a row is rewritten below when that copy still does.
  const ownedRows = await sql`SELECT id, description, short_description, seo_description
    FROM products WHERE vendor_id = ${VENDOR.id}`;
  const storedById = new Map(ownedRows.map((row) => [String(row.id), row]));

  // The drawings left a folder named after the supplier for /product-structure.
  // A row an earlier build stored with the old path is moved over here, so no
  // page serves a URL that names the supplier.
  const legacyImages = await sql`SELECT product_id, src FROM product_images
    WHERE src LIKE ${"/products/synvenio/%"}`;
  const legacySrcByProduct = new Map(legacyImages.map((row) => [String(row.product_id), String(row.src)]));

  const report = {
    created: 0,
    kept: 0,
    copyScrubbed: 0,
    imagesRepointed: 0,
    recategorised: 0,
    variants: 0,
    images: 0,
    links: 0,
    noCategory: [],
    failed: [],
  };

  for (const listing of listings) {
    try {
      let slug = listing.slug;
      for (let suffix = 2; existingSlugs.has(slug); suffix += 1) {
        slug = `${listing.slug.slice(0, 76)}-${suffix}`;
      }
      existingSlugs.add(slug);

      const categoryId = listing.categorySlug ? categoryIdBySlug.get(listing.categorySlug) ?? null : null;
      if (!categoryId) report.noCategory.push(`${listing.id} (${listing.categorySlug ?? "none"})`);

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
        // The supplier is never named on the storefront, so a listing an
        // earlier build stored with its name is rewritten from this build's
        // copy. Copy edited in the admin form keeps its wording.
        if (namesSupplier(storedById.get(listing.id))) {
          await sql`UPDATE products SET
              description = ${listing.description || null},
              short_description = ${listing.shortDescription || null},
              seo_description = ${listing.seoDescription || null},
              updated_at = now()
            WHERE id = ${listing.id} AND vendor_id = ${VENDOR.id}`;
          report.copyScrubbed += 1;
        }
        const legacySrc = legacySrcByProduct.get(listing.id);
        if (listing.image && legacySrc && legacySrc !== listing.image.src) {
          const moved = await sql`UPDATE product_images SET src = ${listing.image.src}
            WHERE product_id = ${listing.id} AND src = ${legacySrc} RETURNING product_id`;
          report.imagesRepointed += moved.length;
        }
        // Place an earlier build's listing where it belongs now. Only a row still
        // sitting in the category the previous build gave it is moved, so a
        // category set by hand is never overwritten.
        const targetId = listing.categorySlug ? categoryIdBySlug.get(listing.categorySlug) ?? null : null;
        const previousId = listing.previousCategorySlug
          ? categoryIdBySlug.get(listing.previousCategorySlug) ?? null
          : null;
        if (targetId && previousId && targetId !== previousId) {
          const current = await sql`SELECT primary_category_id FROM products
            WHERE id = ${listing.id} AND vendor_id = ${VENDOR.id}`;
          if (current.length && String(current[0].primary_category_id) === previousId) {
            await sql`UPDATE products SET primary_category_id = ${targetId}, updated_at = now()
              WHERE id = ${listing.id}`;
            await sql`DELETE FROM product_categories
              WHERE product_id = ${listing.id} AND category_id = ${previousId}`;
            await sql`INSERT INTO product_categories (product_id, category_id)
              VALUES (${listing.id}, ${targetId}) ON CONFLICT DO NOTHING`;
            report.recategorised += 1;
          }
        }
        continue;
      }
      report.created += 1;

      if (categoryId) {
        const link = await sql`INSERT INTO product_categories (product_id, category_id)
          VALUES (${listing.id}, ${categoryId}) ON CONFLICT DO NOTHING RETURNING product_id`;
        report.links += link.length;
      }

      for (const [index, pack] of listing.packs.entries()) {
        const variantId = `${listing.id}_${String(pack.label).toLowerCase().replace(/[^a-z0-9]+/g, "") || `pack${index + 1}`}`;
        const variant = await sql`INSERT INTO product_variants
            (id, product_id, sku, name, price_cents, stock_quantity, is_active)
          VALUES (${variantId}, ${listing.id}, ${null}, ${pack.label}, ${null}, ${0}, ${true})
          ON CONFLICT (id) DO NOTHING
          RETURNING id`;
        report.variants += variant.length;
      }

      // The card is the hero every quote-only listing shows; the structure
      // drawing follows it, in its own row, for the page and for the admin.
      const images = [{ src: cardSrc(slug), alt: listing.name }];
      if (listing.image) images.push({ src: listing.image.src, alt: listing.image.alt });
      for (const [position, image] of images.entries()) {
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
    `created ${report.created}, already present ${report.kept}, ${report.copyScrubbed} supplier-naming copies scrubbed, ` +
      `${report.imagesRepointed} drawings repointed, ${report.recategorised} recategorised, ` +
      `${report.variants} pack sizes, ${report.images} images, ${report.links} category links`,
  );
  if (report.noCategory.length) {
    log(`WARNING ${report.noCategory.length} listings had no matching category: ${report.noCategory.slice(0, 5).join(", ")}`);
  }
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
    console.error("[synvenio-listings] import failed:", describe(error));
  });
}
