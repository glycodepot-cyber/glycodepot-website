#!/usr/bin/env node
/**
 * Add the 204 Glycoscitech catalogue listings to the storefront, owned by the
 * Glycoscitech vendor.
 *
 * Source of the copy: docs/glycoscitech-products.csv, which is the listing pack
 * for the 204 products on the Glycoscitech catalogue (glycosci-tech.com),
 * converted to CSV from docs/glycoscitech-src/table.md (the original export).
 *
 * What a row becomes:
 *   products          one active quote-only listing, slug carries the CAS where it has one
 *   product_variants  one variant per pack size, with no storefront price
 *   product_images    the listing's own branded card, /product-image/<slug>.png
 *   product_categories a link to the sub-category's parent category
 *   vendors           the Glycoscitech vendor, assigned as the listing owner
 *
 * The image is not the supplier's: their pictures carry blank labels, so each
 * listing points at the GlycoDepot card rendered from its own name and pack
 * sizes (app/product-image/[file]/route.tsx). Nothing is hotlinked and the
 * deployment needs no read-write token.
 *
 * Safety rules, same as the other catalogue fills:
 *  - Listings are matched by id, which is derived from the catalogue number.
 *    Nothing is updated once it exists: the admin form is the editor, so a
 *    price or a description corrected there is never undone by a rebuild.
 *  - Only the vendor link is filled in on an existing listing, and only when
 *    the listing has no owner yet.
 *  - It runs from `prebuild`, where DATABASE_URL exists. Without it the script
 *    logs and exits 0: a catalogue fill must never break a deployment.
 *
 * Usage:
 *   DATABASE_URL=postgres://… node scripts/import-glycoscitech.mjs
 *   node scripts/import-glycoscitech.mjs --dry-run
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseCsv } from "./import-glyconovo-content.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSV_PATH = path.join(ROOT, "docs", "glycoscitech-products.csv");
const CORRECTIONS_PATH = path.join(ROOT, "lib", "data", "glycoscitech-corrections.json");
// Kept in step with lib/catalog/card.ts, which serves and tests these URLs; a
// test asserts the two produce the same string.
const CARD_SRC_PREFIX = "/product-image";
const ID_PREFIX = "gsc_";

export const cardSrc = (slug) => `${CARD_SRC_PREFIX}/${slug}.png`;
// The catalogue's USD figures are the supplier's own figures, not a price
// GlycoDepot has confirmed, so they are never written to price_cents: they go
// into the internal "supplier price" attribute, which the vendor enquiry draft
// reads back and no customer-facing page renders. Stock is set by the owner
// once the supplier confirms it, so an imported listing starts at 0; a
// quote-only listing stays selectable and orderable through the quote flow.

const VENDOR = {
  id: "vnd_glycoscitech",
  slug: "glycoscitech",
  name: "Glycoscitech",
  legalName: "Glycoscitech Co., Ltd",
  contactEmail: "glycoscitech@hotmail.com",
  website: "https://glycosci-tech.com",
  country: "China",
  notes: "Supplier of the 204 catalogue listings imported from the Glycoscitech catalogue.",
};

/**
 * The pack files GlycoDepot's own departments against GlycoDepot's categories.
 * A sub-category becomes the listing's primary category where the storefront
 * already has that category; otherwise the department is used, so every listing
 * still lands in a navigable page.
 */
const CATEGORY_BY_SUBCATEGORY = {
  "Glycosaminoglycans (GAGs)": "glycosaminoglycans-gags",
  Oligosaccharides: "oligosaccharides",
  Enzymes: "enzymes",
  Hydrolase: "hydrolase",
  Glycosidases: "glycosidases",
  Antibodies: "glycobiology",
  "Labelled Lectins": "labelled-lectins",
  "Reference standards": "glycoanalysis",
};

const CATEGORY_BY_DEPARTMENT = {
  Glycobiology: "glycobiology",
  Glycoanalysis: "glycoanalysis",
};

const log = (...args) => console.log("[glycoscitech]", ...args);

function describe(error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return `${code ? `${code} ` : ""}${error instanceof Error ? error.message : String(error)}`;
}

/** True when the last digit of a CAS Registry Number matches its checksum. */
export function isValidCas(cas) {
  if (!/^\d{2,7}-\d{2}-\d$/.test(cas)) return false;
  const digits = cas.replace(/-/g, "");
  const body = digits.slice(0, -1).split("").reverse();
  const sum = body.reduce((acc, digit, index) => acc + (index + 1) * Number(digit), 0);
  return sum % 10 === Number(digits.at(-1));
}

const slugify = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const usd = (cents) => `$${(Number(cents) / 100).toFixed(2)}`;

const dollarsToCents = (value) => {
  const cleaned = String(value ?? "").replace(/[$,\s]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  // A stored .99 is the catalogue's internal "quote only" marker, never a price.
  return cents > 0 && cents % 100 !== 99 ? cents : null;
};

/** "10 mg — $252; 20 mg — $420" → [{ name: "10 mg", cents: 25200 }, …]. */
export function parsePacks(cell) {
  const packs = [];
  for (const piece of String(cell ?? "").split(";")) {
    const text = piece.trim();
    if (!text) continue;
    const match =
      text.match(/^(.*?)\s*[—–]\s*(\$[\d,]+(?:\.\d+)?|quote)\s*$/i) ??
      text.match(/^(.*?)\s+-\s+(\$[\d,]+(?:\.\d+)?|quote)\s*$/i);
    if (!match) continue;
    packs.push({ name: match[1].trim(), cents: dollarsToCents(match[2]) });
  }
  return packs;
}

/** The storefront category slug for a listing, by sub-category then department. */
export function categorySlugFor(department, subCategory) {
  return CATEGORY_BY_SUBCATEGORY[subCategory] ?? CATEGORY_BY_DEPARTMENT[department] ?? null;
}

/** The listing name: the pack title without the catalogue number in brackets. */
export function cleanName(title, code) {
  const text = String(title ?? "").trim();
  const withoutCode = text
    .replace(new RegExp(`\\s*[（(]\\s*${code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[)）]\\s*$`, "i"), "")
    .trim();
  return (withoutCode || text).replace(/\s{2,}/g, " ");
}

export async function readListings() {
  const corrections = JSON.parse(await fs.readFile(CORRECTIONS_PATH, "utf-8"));
  const [header, ...records] = parseCsv(await fs.readFile(CSV_PATH, "utf-8"));
  const headers = header.map((name) => name.trim().toLowerCase());
  for (const required of ["product title", "catalog no.", "pack sizes", "price (usd)"]) {
    if (!headers.includes(required)) throw new Error(`docs/glycoscitech-products.csv is missing "${required}"`);
  }
  const rows = records.map((cells) =>
    Object.fromEntries(headers.map((name, index) => [name, (cells[index] ?? "").trim()])),
  );

  return rows.map((row) => {
    const code = row["catalog no."];
    const fix = corrections[code] ?? null;
    const title = fix?.title ?? row["product title"];
    const name = cleanName(title, code);
    const cas = fix?.cas ?? row["cas no."] ?? "";
    let packs = parsePacks(fix?.price ?? row["price (usd)"]);
    if (!packs.length) {
      const single = dollarsToCents(fix?.price ?? row["from"]);
      // A row whose pack column was lost still has one price: sell it as one pack
      // rather than inventing sizes.
      packs = [{ name: "1 pack", cents: single }];
    }
    const description = String(row["full description"] ?? "");
    const junk = fix?.leadingNameInCopy;
    const correctedDescription =
      junk && description.startsWith(`${junk} `)
        ? `${name} ${description.slice(junk.length + 1)}`
        : description;
    // The pack's keyword list opens with the catalogue number, which is a
    // supplier reference: it would otherwise reach the page's meta keywords.
    const keywords = String(row["keywords"] ?? "")
      .split(/[,;]/)
      .map((word) => word.trim())
      .filter((word) => word && word.toLowerCase() !== code.toLowerCase())
      .join(", ");
    const categorySlug = categorySlugFor(
      row["glycodepot department"],
      row["glycodepot sub-category"],
    );
    return {
      code,
      name,
      cas,
      department: row["glycodepot department"],
      subCategory: row["glycodepot sub-category"],
      categorySlug,
      purity: row["purity"] ?? "",
      storage: row["storage"] ?? "",
      shortDescription: row["short description"] ?? "",
      description: correctedDescription,
      keyword: keywords,
      packs,
    };
  });
}

const seoDescription = (text) => {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= 158) return clean;
  const cut = clean.slice(0, 158);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[,;:]$/, "")}.`;
};

/**
 * The first import wrote the catalogue's USD figures as storefront prices. They
 * are supplier references until the owner confirms them against a quotation, so
 * they belong in the internal "supplier price" attribute instead: every
 * customer-facing surface (product page, cards, structured data, merchant feed,
 * checkout) reads price_cents.
 *
 * Runs once, recorded in catalog_imports. A price typed into /admin/products
 * after that run is the owner's decision and survives every later build.
 */
const PRICE_HIDE_RUN = "glycoscitech-quote-only-2026-12-06";

export async function hideCataloguePrices(sql) {
  const done = await sql`SELECT 1 FROM catalog_imports WHERE source_filename = ${PRICE_HIDE_RUN} LIMIT 1`;
  if (done.length) return 0;

  const rows = await sql`SELECT p.id, p.price_cents,
      COALESCE((
        SELECT json_agg(json_build_object('name', v.name, 'cents', v.price_cents) ORDER BY v.price_cents, v.name)
        FROM product_variants v
        WHERE v.product_id = p.id AND v.price_cents IS NOT NULL
      ), '[]'::json) AS packs
    FROM products p
    WHERE p.id LIKE 'gsc\\_%'`;

  let moved = 0;
  for (const row of rows) {
    const packs = Array.isArray(row.packs) ? row.packs : [];
    if (!packs.length && row.price_cents === null) continue;
    const label = packs.length
      ? packs.map((pack) => `${usd(pack.cents)} (${pack.name})`).join("; ")
      : usd(row.price_cents);
    await sql`UPDATE products SET
        price_cents = NULL, compare_at_price_cents = NULL,
        is_rfq = true, stock_quantity = 0,
        attributes = COALESCE(attributes, '{}'::jsonb) || jsonb_build_object('supplier price', ${label}::text),
        updated_at = now()
      WHERE id = ${row.id}`;
    await sql`UPDATE product_variants SET
        price_cents = NULL, compare_at_price_cents = NULL, stock_quantity = 0, updated_at = now()
      WHERE product_id = ${row.id}`;
    moved += 1;
  }

  await sql`INSERT INTO catalog_imports (source_filename, source_sha256, imported_products, notes)
    VALUES (${PRICE_HIDE_RUN}, ${"one-shot"}, ${moved},
            ${JSON.stringify({ movedTo: "supplier price", products: moved })}::jsonb)`;
  return moved;
}

/**
 * The listings first shipped with a shared pack shot per sub-category: a photo
 * of vials whose labels are blank, which says nothing about the product. Each
 * listing now gets its own GlycoDepot card, so the rows that still point at the
 * old shot are moved over once. Runs once, recorded in catalog_imports; nothing
 * an admin has chosen since is touched.
 */
const PRODUCT_CARD_RUN = "glycoscitech-product-cards-2026-12-07";

export async function applyProductCards(sql) {
  const done = await sql`SELECT 1 FROM catalog_imports WHERE source_filename = ${PRODUCT_CARD_RUN} LIMIT 1`;
  if (done.length) return 0;

  const rows = await sql`SELECT id, slug, name FROM products WHERE id LIKE 'gsc\\_%'`;
  let moved = 0;
  for (const row of rows) {
    const src = cardSrc(String(row.slug));
    const alt = String(row.name);
    const stale = await sql`UPDATE product_images SET src = ${src}, alt = ${alt}
      WHERE product_id = ${row.id} AND src LIKE '/products/glycoscitech/%'
      RETURNING product_id`;
    if (stale.length) {
      moved += stale.length;
      continue;
    }
    const missing = await sql`INSERT INTO product_images (product_id, src, alt, position)
      SELECT ${row.id}, ${src}, ${alt}, 0
      WHERE NOT EXISTS (SELECT 1 FROM product_images WHERE product_id = ${row.id})
      RETURNING product_id`;
    moved += missing.length;
  }

  await sql`INSERT INTO catalog_imports (source_filename, source_sha256, imported_products, notes)
    VALUES (${PRODUCT_CARD_RUN}, ${"one-shot"}, ${moved},
            ${JSON.stringify({ cardImages: moved })}::jsonb)`;
  return moved;
}

/**
 * Apply the listings through any tagged-template SQL function (the Neon driver
 * at build time, PGlite in the replay test).
 */
export async function runImport(sql, { dryRun = false } = {}) {
  const listings = await readListings();
  const codes = new Set();
  for (const listing of listings) {
    if (!listing.code) throw new Error("a row has no catalogue number");
    if (codes.has(listing.code)) throw new Error(`catalogue number ${listing.code} appears twice`);
    codes.add(listing.code);
  }
  log(`${listings.length} listings, ${new Set(listings.map((l) => l.code)).size} catalogue numbers`);

  if (dryRun) {
    for (const listing of listings.slice(0, 5)) {
      log(
        `${listing.code} · ${listing.name} · ${listing.categorySlug} · ` +
          listing.packs.map((pack) => `${pack.name}=${pack.cents ?? "quote"}`).join(", "),
      );
    }
    log(`dry run: nothing written`);
    return { dryRun: true, listings: listings.length };
  }

  const report = {
    created: 0,
    kept: 0,
    variants: 0,
    images: 0,
    links: 0,
    vendorLinked: 0,
    skuCleared: 0,
    slugRenamed: 0,
    noCategory: [],
    failed: [],
  };

  // seed-vendors runs before this in `prebuild`, but a preview database may be
  // older than that script; the vendor table is required for the vendor link.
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
  await sql`INSERT INTO vendors (id, slug, name, legal_name, contact_email, website, country, notes)
    VALUES (${VENDOR.id}, ${VENDOR.slug}, ${VENDOR.name}, ${VENDOR.legalName}, ${VENDOR.contactEmail},
            ${VENDOR.website}, ${VENDOR.country}, ${VENDOR.notes})
    ON CONFLICT (id) DO NOTHING`;
  await sql`UPDATE vendors SET
      website = COALESCE(NULLIF(website, ''), ${VENDOR.website}),
      contact_email = COALESCE(NULLIF(contact_email, ''), ${VENDOR.contactEmail}),
      legal_name = COALESCE(NULLIF(legal_name, ''), ${VENDOR.legalName}),
      country = COALESCE(NULLIF(country, ''), ${VENDOR.country}),
      updated_at = now()
    WHERE id = ${VENDOR.id}`;

  const categoryRows = await sql`SELECT id, slug FROM categories`;
  const categoryIdBySlug = new Map(categoryRows.map((row) => [String(row.slug), String(row.id)]));
  const existingSlugs = new Set(
    (await sql`SELECT slug FROM products`).map((row) => String(row.slug)),
  );
  log(`${categoryIdBySlug.size} categories and ${existingSlugs.size} existing slugs read`);

  for (const listing of listings) {
    try {
      const id = `${ID_PREFIX}${slugify(listing.code).replace(/-/g, "")}`;
      // The CAS in the slug is what puts the number in the image file name and
      // the specification table. A listing without one gets a plain name-only
      // slug: the vendor's catalogue number is internal and must not end up in
      // a public URL.
      const nameSlug = slugify(listing.name).slice(0, 80).replace(/-+$/, "");
      const casSuffix = isValidCas(listing.cas) ? `-cas-${listing.cas}` : "";
      let slug = `${nameSlug}${casSuffix}`;
      for (let suffix = 2; existingSlugs.has(slug); suffix += 1) {
        slug = `${nameSlug.slice(0, 76)}${casSuffix}-${suffix}`;
      }
      existingSlugs.add(slug);

      const categoryId = listing.categorySlug
        ? (categoryIdBySlug.get(listing.categorySlug) ?? null)
        : null;
      if (!categoryId) report.noCategory.push(listing.code);

      const quoted = listing.packs.filter((pack) => pack.cents !== null);
      const supplierPrice = quoted.length
        ? quoted.map((pack) => `${usd(pack.cents)} (${pack.name})`).join("; ")
        : null;
      const attributes = {
        "supplier catalog number": listing.code,
        ...(supplierPrice ? { "supplier price": supplierPrice } : {}),
        ...(listing.purity ? { Purity: listing.purity } : {}),
        ...(listing.storage ? { Storage: listing.storage } : {}),
      };
      const seoTitle = `${listing.name}${isValidCas(listing.cas) ? `, CAS ${listing.cas}` : ""} | GlycoDepot`;

      // No SKU on purpose: sku is rendered as a specification row, and the
      // catalogue number behind these listings is a supplier reference kept for
      // back-office work. It stays in attributes, which the vendor enquiry
      // draft reads and the product page filters out.
      const created = await sql`INSERT INTO products
          (id, slug, sku, name, short_description, description, primary_category_id, unit,
           price_cents, currency, stock_quantity, is_rfq, is_active, vendor, vendor_id, tags,
           attributes, seo_title, seo_description, focus_keyword)
        VALUES (${id}, ${slug}, ${null}, ${listing.name},
                ${listing.shortDescription || null}, ${listing.description || null},
                ${categoryId}, ${null}, ${null}, ${"USD"},
                ${0}, ${true}, ${true},
                ${VENDOR.legalName}, ${VENDOR.id}, ARRAY[]::text[],
                ${JSON.stringify(attributes)}::jsonb, ${seoTitle},
                ${seoDescription(listing.shortDescription) || null}, ${listing.keyword || null})
        ON CONFLICT (id) DO NOTHING
        RETURNING id`;

      if (!created.length) {
        // Already imported: only an ownerless listing is adopted, so a vendor
        // change made in the admin survives every rebuild. A row imported before
        // the catalogue number stopped being the SKU still carries it; it is
        // cleared here rather than left on a public specification table.
        const adopted = await sql`UPDATE products
            SET vendor_id = COALESCE(vendor_id, ${VENDOR.id}),
                vendor = COALESCE(vendor, ${VENDOR.legalName}),
                sku = CASE WHEN sku = ${listing.code} THEN NULL ELSE sku END,
                focus_keyword = CASE WHEN focus_keyword ILIKE ${`%${listing.code}%`}
                                     THEN ${listing.keyword || null} ELSE focus_keyword END,
                updated_at = now()
            WHERE id = ${id}
              AND (vendor_id IS NULL OR sku = ${listing.code} OR focus_keyword ILIKE ${`%${listing.code}%`})
            RETURNING id`;
        report.vendorLinked += adopted.length;
        // A listing imported before the slug stopped carrying the catalogue
        // number still has it in its URL; it is renamed on this run.
        const legacySlug = `${nameSlug}-${slugify(listing.code)}`;
        if (legacySlug !== slug && existingSlugs.has(legacySlug)) {
          const renamed = await sql`UPDATE products SET slug = ${slug}, updated_at = now()
            WHERE id = ${id} AND slug = ${legacySlug}
            RETURNING id`;
          if (renamed.length) {
            existingSlugs.delete(legacySlug);
            existingSlugs.add(slug);
            report.slugRenamed += 1;
          }
        }
        const clearedSku = await sql`UPDATE product_variants SET sku = NULL
          WHERE product_id = ${id} AND sku LIKE ${`${listing.code}%`}
          RETURNING id`;
        report.skuCleared += clearedSku.length;
        report.kept += 1;
      } else {
        report.created += 1;
        const link = await sql`INSERT INTO product_categories (product_id, category_id)
          VALUES (${id}, ${categoryId}) ON CONFLICT DO NOTHING RETURNING product_id`;
        report.links += link.length;

        for (const [index, pack] of listing.packs.entries()) {
          const variantId = `${id}_${slugify(pack.name) || `pack${index + 1}`}`;
          const variant = await sql`INSERT INTO product_variants
              (id, product_id, sku, name, price_cents, stock_quantity, is_active)
            VALUES (${variantId}, ${id}, ${null},
                    ${pack.name}, ${null}, ${0}, ${true})
            ON CONFLICT (id) DO NOTHING
            RETURNING id`;
          report.variants += variant.length;
        }

        const alt = `${listing.name}${isValidCas(listing.cas) ? `, CAS ${listing.cas}` : ""}`;
        const src = cardSrc(slug);
        const image = await sql`INSERT INTO product_images (product_id, src, alt, position)
          SELECT ${id}, ${src}, ${alt}, 0
          WHERE NOT EXISTS (
            SELECT 1 FROM product_images WHERE product_id = ${id} AND src = ${src}
          )
          RETURNING product_id`;
        report.images += image.length;
      }
    } catch (error) {
      // One bad row must not stop the other 203; the log names it.
      report.failed.push(`${listing.code}: ${describe(error)}`);
    }
  }

  const pricesMoved = await hideCataloguePrices(sql);
  const cardsMoved = await applyProductCards(sql);

  log(
    `created ${report.created}, already present ${report.kept} (vendor link filled on ${report.vendorLinked}), ` +
      `${report.variants} pack sizes, ${report.images} photos, ${report.links} category links` +
      (report.slugRenamed ? `, ${report.slugRenamed} slugs renamed` : "") +
      (pricesMoved ? `, ${pricesMoved} catalogue prices moved out of the storefront` : "") +
      (cardsMoved ? `, ${cardsMoved} listing${cardsMoved === 1 ? "" : "s"} moved to their own product card` : ""),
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
    console.error("[glycoscitech] import failed:", describe(error));
  });
}
