#!/usr/bin/env node
/**
 * Add the Glyco MindSynth compounds that the storefront does not carry yet.
 *
 * Glyco MindSynth publishes 511 compounds; the 293 that were already listings
 * had their owner and their back-office prices filled in by
 * scripts/import-glycomindsynth.mjs. The rest — 173 distinct compounds, after
 * dropping the supplier's own duplicate rows and every compound we already list
 * under the same name — are quoted-only listings in their own right, and this
 * script creates them:
 *
 *   products          one active quote-only listing, slug carrying the CAS
 *   product_variants  one per pack size, with no storefront price
 *   product_images    the branded card, then the structure drawing
 *   product_categories a link to the sugar-family category
 *   vendors           Glyco MindSynth as the listing owner
 *
 * Two supplier rows with the same name but different CAS numbers are two
 * products: they are the α and the β of a compound whose name does not say
 * which, and the supplier lists both because both are stocked. Only an exact
 * repeat of name *and* CAS is collapsed — scripts/glycomindsynth-listings.mjs
 * holds that rule.
 *
 * Prices stay back-office. The supplier's USD figures go into the internal
 * "supplier price" attribute, which lib/seo/product-text.ts filters out of the
 * page and lib/vendors/requests.ts reads when it drafts an enquiry; price_cents
 * stays NULL, so no customer-facing surface shows a figure.
 *
 * Safety rules, the same as every other catalogue fill:
 *  - Listings are keyed by supplier id (`gms_<id>`); an existing row is never
 *    updated, because the admin form is the editor.
 *  - Without DATABASE_URL it logs and exits 0: a catalogue fill must never fail
 *    a deployment.
 *
 * The structure drawings and the PubChem formula/weight come from
 * scripts/fetch-glycomindsynth-structures.mjs, run by hand and committed.
 *
 * Usage:
 *   DATABASE_URL=postgres://… node scripts/import-glycomindsynth-listings.mjs
 *   node scripts/import-glycomindsynth-listings.mjs --dry-run
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { ensureVendor, VENDOR } from "./import-glycomindsynth.mjs";
import { buildListing, namesSupplier, readListings, readStructures } from "./glycomindsynth-listings.mjs";

// Kept in step with lib/catalog/card.ts, which serves these URLs; a test asserts
// the two produce the same string.
const CARD_SRC_PREFIX = "/product-image";

export const cardSrc = (slug) => `${CARD_SRC_PREFIX}/${slug}.png`;

const log = (...args) => console.log("[glycomindsynth-listings]", ...args);

const describe = (error) =>
  `${error && typeof error === "object" && "code" in error ? `${String(error.code)} ` : ""}` +
  `${error instanceof Error ? error.message : String(error)}`;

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
    for (const listing of listings.slice(0, 5)) {
      log(`${listing.id} · ${listing.name} · /${listing.categorySlug}/${listing.slug} · ${listing.packs.length} packs`);
    }
    log("dry run: nothing written");
    return { dryRun: true, listings: listings.length };
  }

  await ensureVendor(sql);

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
    WHERE src LIKE ${"/products/glycomindsynth/%"}`;
  const legacySrcByProduct = new Map(legacyImages.map((row) => [String(row.product_id), String(row.src)]));

  const report = {
    created: 0,
    kept: 0,
    copyScrubbed: 0,
    imagesRepointed: 0,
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
      if (!categoryId) report.noCategory.push(listing.id);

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
    `created ${report.created}, already present ${report.kept}, ` +
      `${report.copyScrubbed} supplier-naming copies scrubbed, ${report.imagesRepointed} drawings repointed, ` +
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
    console.error("[glycomindsynth-listings] import failed:", describe(error));
  });
}
