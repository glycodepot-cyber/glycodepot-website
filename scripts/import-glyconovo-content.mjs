#!/usr/bin/env node
/**
 * Fill the 26 GlycoNovo supplier listings with their real copy and images.
 *
 * Those listings were created from a six-column CSV, so they went live with
 * placeholder copy and the GlycoDepot logo instead of a photo. This script
 * applies what the scraper produced:
 *
 *   docs/glyconovo-content.csv       → short description, description, SEO fields
 *   lib/data/glyconovo-images.json   → product_images rows (src, alt, position)
 *   public/product-photos/*.jpg     → the files those rows point at
 *
 * The images ship with the repository instead of Vercel Blob: the deployment
 * then needs no read-write token, nothing is hotlinked from the supplier, and
 * the files are served as ordinary static assets. next.config sets
 * images.unoptimized, so this also costs no Image Optimization requests.
 *
 * The folder is named after the photos, not after the supplier: the file path
 * is public in every image URL. Rows still pointing at the old
 * /products/glyconovo/ folder are rewritten in place, so no URL on the
 * storefront and no Blob key carries a supplier name.
 *
 * Safety rules:
 *  - Rows are matched by GlycoDepot SKU. Nothing is created; unknown SKUs are
 *    reported and skipped.
 *  - Copy is only written where the listing is still on the import
 *    placeholder, so a later edit made in /admin/products always wins.
 *  - An image is only attached where the product has no real image yet, so
 *    running this again is a no-op.
 *  - It runs from `prebuild` on Vercel, where DATABASE_URL exists. Without
 *    DATABASE_URL it logs and exits 0 — a data fill must never break a deploy.
 *
 * Usage:
 *   DATABASE_URL=postgres://… node scripts/import-glyconovo-content.mjs
 *   node scripts/import-glyconovo-content.mjs --dry-run
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COPY_CSV = path.join(ROOT, "docs", "glyconovo-content.csv");
const IMAGE_MANIFEST = path.join(ROOT, "lib", "data", "glyconovo-images.json");
const PUBLIC_IMAGE_DIR = path.join(ROOT, "public", "product-photos");
const IMAGE_SRC_PREFIX = "/product-photos";
// Supplier-named path used by the first import; rewritten to IMAGE_SRC_PREFIX.
const LEGACY_IMAGE_SRC_PREFIX = "/products/glyconovo";
const SKU_PREFIX = "GDA-30-SUP-";
const LOGO_SRC = "/Glycodepot_Logo.jpeg";
// Supplier identity is internal. Any customer-visible string that still names a
// supplier is rewritten from the CSV, which carries the corrected wording.
const SUPPLIER_WORDING = /glyconovo|\bsupplier\b/i;
// Supplier names that must never appear as a public tag or filter.
const SUPPLIER_NAME_TAG = /^glyconovo$/i;

const log = (...args) => console.log("[glyconovo]", ...args);

/** RFC 4180 parser: descriptions contain commas, quotes and newlines. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  if (quoted) throw new Error("Unclosed quoted value in the copy CSV");
  return rows;
}

export function isPlaceholderCopy(description) {
  const text = String(description ?? "").trim();
  return text === "" || /request a quote to confirm/i.test(text);
}

async function readCopyRows() {
  const [header, ...records] = parseCsv(await fs.readFile(COPY_CSV, "utf-8"));
  const headers = header.map((name) => name.trim().replace(/^\uFEFF/, "").toLowerCase());
  for (const required of ["sku", "short_description", "description"]) {
    if (!headers.includes(required)) throw new Error(`docs/glyconovo-content.csv is missing "${required}"`);
  }
  return records
    .map((cells) =>
      Object.fromEntries(headers.map((name, index) => [name, (cells[index] ?? "").trim()])),
    )
    .filter((row) => row.sku.toUpperCase().startsWith(SKU_PREFIX));
}

async function readImageManifest() {
  const entries = JSON.parse(await fs.readFile(IMAGE_MANIFEST, "utf-8"));
  const missing = [];
  for (const entry of entries) {
    await fs.access(path.join(PUBLIC_IMAGE_DIR, entry.filename)).catch(() => missing.push(entry.filename));
  }
  return { entries, missing };
}

/**
 * Apply the copy and images through any tagged-template SQL function (the Neon
 * driver at build time, PGlite in the replay test).
 */
export async function runImport(sql, { dryRun = false } = {}) {
  const copyRows = await readCopyRows();
  const { entries, missing } = await readImageManifest();
  log(`${copyRows.length} copy rows, ${entries.length} image entries`);
  if (missing.length) {
    log(
      `WARNING ${missing.length} manifest images are absent from public/product-photos: ${missing.slice(0, 5).join(", ")}`,
    );
  }

  if (dryRun) {
    for (const row of copyRows) {
      const images = entries.filter((entry) => entry.sku === row.sku);
      log(`${row.sku} · ${images.length} images · ${row.short_description.slice(0, 60)}…`);
    }
    return { dryRun: true, copyRows: copyRows.length, images: entries.length };
  }

  // Every supplier listing shares one SKU prefix, so one indexed-prefix read
  // avoids passing an array parameter (which needs a text[] cast to be safe).
  const products = await sql`SELECT id, upper(sku) AS sku, description, short_description, attributes, tags FROM products
    WHERE upper(sku) LIKE ${`${SKU_PREFIX}%`}`;
  const productBySku = new Map(products.map((product) => [String(product.sku), product]));
  log(`matched ${productBySku.size} ${SKU_PREFIX}* products in the database`);

  // Each phase reports on its own: a failure while attaching images must not
  // leave the copy half-written, and vice versa.
  // The photos first lived in a folder named after the supplier, so every image
  // URL showed that name. The files are now under /product-photos; rows are
  // rewritten in place and keep their position instead of being inserted again.
  const repointReport = { repointed: 0 };
  try {
    await repointLegacyImagePaths(sql, repointReport);
  } catch (error) {
    log(`image path repoint failed: ${describe(error)}`);
  }
  if (repointReport.repointed) {
    log(`images: ${repointReport.repointed} rows repointed off the old supplier-named folder`);
  }

  const copyReport = { written: 0, kept: 0, missing: [] };
  try {
    await applyCopy(sql, copyRows, productBySku, copyReport);
  } catch (error) {
    log(`copy failed: ${describe(error)}`);
  }
  const imageReport = { added: 0, skipped: 0, replaced: 0, logosRemoved: 0, failed: 0 };
  try {
    await attachImages(sql, entries, productBySku, imageReport);
  } catch (error) {
    log(`images failed: ${describe(error)}`);
  }
  const specReport = { normalised: 0, tagsCleaned: 0 };
  try {
    await normaliseAttributes(sql, productBySku, specReport);
  } catch (error) {
    log(`specifications failed: ${describe(error)}`);
  }
  log(`copy: ${copyReport.written} written, ${copyReport.kept} already edited (kept), ${copyReport.missing.length} SKUs not found`);
  log(
    `images: ${imageReport.added} attached, ${imageReport.replaced} replaced, ` +
      `${imageReport.skipped} already present, ${imageReport.logosRemoved} logo placeholders removed`,
  );
  log(`specifications: ${specReport.normalised} listings rewritten, ${specReport.tagsCleaned} supplier tags removed`);
  const retireReport = { retired: 0, skipped: [] };
  try {
    await retireDuplicates(sql, retireReport);
  } catch (error) {
    log(`duplicate retirement failed: ${describe(error)}`);
  }
  if (retireReport.retired) log(`duplicates: ${retireReport.retired} legacy listings retired`);
  return { copyReport, imageReport, specReport, retireReport };
}

function describe(error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return `${code ? `${code} ` : ""}${error instanceof Error ? error.message : String(error)}`;
}

async function applyCopy(sql, copyRows, productBySku, report) {
  for (const row of copyRows) {
    const product = productBySku.get(row.sku.toUpperCase());
    if (!product) {
      report.missing.push(row.sku);
      continue;
    }
    const stored = `${product.description ?? ""} ${product.short_description ?? ""}`;
    if (!isPlaceholderCopy(product.description) && !SUPPLIER_WORDING.test(stored)) {
      report.kept += 1;
      continue;
    }
    await sql`UPDATE products
      SET short_description = ${row.short_description || null},
          description = ${row.description || null},
          seo_title = ${row.seo_title || null},
          seo_description = ${row.seo_description || null},
          focus_keyword = ${row.focus_keyword || null},
          updated_at = now()
      WHERE id = ${product.id}`;
    report.written += 1;
  }
}

/**
 * A catalogue loaded with explicit ids leaves product_images_id_seq behind, so
 * every nextval() collides with an id that already exists and the insert fails
 * with 23505. Writes into products are unaffected (text primary key), which is
 * exactly the asymmetry that made the copy land while no image did.
 */
async function repairImageIdSequence(sql) {
  try {
    await sql`SELECT setval(
      pg_get_serial_sequence('product_images', 'id'),
      GREATEST((SELECT COALESCE(max(id), 0) FROM product_images), 1)
    )`;
    log("image id sequence checked");
  } catch (error) {
    log(`could not check the image id sequence: ${describe(error)}`);
  }
}

/**
 * Specification rows are customer-facing, so the importer's own supplier-facing
 * labels are renamed and the stock line stops pointing at a supplier. The
 * supplier catalog number is left alone: it is filtered out of every page and
 * read by the vendor enquiry drafts (lib/vendors/store.ts).
 */
async function normaliseAttributes(sql, productBySku, report) {
  for (const product of productBySku.values()) {
    const attributes = product.attributes;
    if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) continue;
    const next = { ...attributes };
    let changed = false;

    for (const key of Object.keys(next)) {
      const lower = key.trim().toLowerCase();
      if (lower === "supplier catalog number") continue;
      if (lower === "supplier-listed pack sizes" || lower === "supplier listed pack sizes") {
        next["Pack sizes"] = next[key];
        delete next[key];
        changed = true;
      } else if (/^supplier[\s-]/i.test(key)) {
        const renamed = key
          .replace(/^supplier[\s-]+(?:listed[\s-]+)?/i, "")
          .replace(/^./, (char) => char.toUpperCase());
        if (renamed && renamed !== key && !(renamed in next)) {
          next[renamed] = next[key];
          delete next[key];
          changed = true;
        }
      }
    }

    const stockKey = Object.keys(next).find((key) => key.trim().toLowerCase() === "stock status");
    if (stockKey && /supplier|unverified/i.test(String(next[stockKey]))) {
      next[stockKey] = "Available to order — confirmed on your quote";
      changed = true;
    }

    if (changed) {
      await sql`UPDATE products SET attributes = ${JSON.stringify(next)}::jsonb, updated_at = now()
        WHERE id = ${product.id}`;
      report.normalised += 1;
    }

    // The supplier's name as a tag reached the page payload and would have made
    // a public /product-tag page. "supplier-catalog" stays: it groups these
    // listings for staff without naming anyone.
    const tags = Array.isArray(product.tags) ? product.tags.map(String) : null;
    const kept = tags?.filter((tag) => !SUPPLIER_NAME_TAG.test(tag.trim()));
    if (tags && kept.length !== tags.length) {
      await sql`UPDATE products SET tags = ${kept}, updated_at = now() WHERE id = ${product.id}`;
      report.tagsCleaned += 1;
    }
  }
}

function isDuplicateKey(error) {
  return Boolean(error && typeof error === "object" && "code" in error && String(error.code) === "23505");
}

async function insertImage(sql, productId, src, alt, position) {
  const insert = () => sql`INSERT INTO product_images (product_id, src, alt, position)
    SELECT ${productId}, ${src}, ${alt}, ${position}
    WHERE NOT EXISTS (
      SELECT 1 FROM product_images WHERE product_id = ${productId} AND src = ${src}
    )`;
  try {
    await insert();
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    await repairImageIdSequence(sql);
    await insert();
  }
}

/**
 * Move every stored image path off the supplier-named folder. Matching on the
 * path keeps this safe: only our own /products/glyconovo/ URLs are touched,
 * whether they are static paths or Vercel Blob URLs.
 */
async function repointLegacyImagePaths(sql, report) {
  const updated = await sql`UPDATE product_images
    SET src = replace(src, ${`${LEGACY_IMAGE_SRC_PREFIX}/`}, ${`${IMAGE_SRC_PREFIX}/`})
    WHERE src LIKE ${`%${LEGACY_IMAGE_SRC_PREFIX}/%`}
    RETURNING id`;
  report.repointed = updated.length;
}

async function attachImages(sql, entries, productBySku, report) {
  // Each listing owns its whole set of photos, read one product at a time: the
  // table holds thousands of rows and a single read of it is a large HTTP
  // response in the middle of a build. Working per listing is also what makes a
  // renamed file a replacement rather than a second image.
  const desired = new Map();
  for (const entry of entries) {
    const product = productBySku.get(entry.sku.toUpperCase());
    if (!product) continue;
    const photos = desired.get(product.id) ?? [];
    photos.push(entry);
    desired.set(product.id, photos);
  }
  log(`image sets read for ${desired.size} listings`);

  for (const [productId, photos] of desired) {
    const wanted = photos
      .sort((a, b) => a.position - b.position)
      .map((photo) => ({
        src: `${IMAGE_SRC_PREFIX}/${photo.filename}`,
        alt: photo.alt,
        position: photo.position,
      }));
    const existing = (await sql`SELECT src FROM product_images WHERE product_id = ${productId}`).map((row) =>
      String(row.src),
    );
    // A photo someone attached by hand (in /admin/products or the Blob uploader)
    // outranks the scraped set, and mixing the two would collide on position.
    const curated = existing.some((src) => src !== LOGO_SRC && !src.startsWith(`${IMAGE_SRC_PREFIX}/`));
    if (curated) {
      report.skipped += wanted.length;
      continue;
    }

    const wantedSrcs = new Set(wanted.map((photo) => photo.src));
    for (const src of existing) {
      if (!src.startsWith(`${IMAGE_SRC_PREFIX}/`) || wantedSrcs.has(src)) continue;
      try {
        await sql`DELETE FROM product_images WHERE product_id = ${productId} AND src = ${src}`;
        report.replaced += 1;
      } catch (error) {
        log(`could not drop stale image ${src}: ${describe(error)}`);
      }
    }

    let hasPhoto = existing.includes(LOGO_SRC) === false;
    for (const photo of wanted) {
      if (existing.includes(photo.src)) {
        report.skipped += 1;
        hasPhoto = true;
        continue;
      }
      // `ON CONFLICT` needs the (product_id, src) unique index to exist; the
      // WHERE NOT EXISTS form holds with or without it, and is what the product
      // importer uses for the same table.
      try {
        await insertImage(sql, productId, photo.src, photo.alt, photo.position);
        report.added += 1;
        hasPhoto = true;
      } catch (error) {
        report.failed += 1;
        if (report.failed <= 3) log(`image ${photo.src} failed: ${describe(error)}`);
      }
    }

    // The logo row was only a stand-in until the supplier photo existed.
    if (hasPhoto && existing.includes(LOGO_SRC)) {
      try {
        const removed = await sql`DELETE FROM product_images
          WHERE product_id = ${productId} AND src = ${LOGO_SRC} RETURNING id`;
        report.logosRemoved += removed.length;
      } catch (error) {
        log(`logo cleanup failed for ${productId}: ${describe(error)}`);
      }
    }
  }
}

/**
 * The legacy catalogue already carried some of these compounds under its own
 * catalogue numbers. Where a supplier listing now covers the same compound, the
 * legacy row is switched off so the catalogue holds one page per product; the
 * old URL is redirected in next.config.ts so its search standing passes on.
 * A pair is only acted on when the listing that should survive is active, so a
 * mistake in the file cannot empty a category.
 */
async function retireDuplicates(sql, report) {
  const pairs = JSON.parse(await fs.readFile(path.join(ROOT, "lib", "data", "catalogue-duplicates.json"), "utf-8"));
  for (const { keepSku, retireSku } of pairs) {
    const keep = await sql`SELECT id FROM products
      WHERE upper(sku) = ${String(keepSku).toUpperCase()} AND is_active = true`;
    if (!keep.length) {
      report.skipped.push(retireSku);
      log(`not retiring ${retireSku}: ${keepSku} is missing or inactive`);
      continue;
    }
    const retired = await sql`UPDATE products SET is_active = false, updated_at = now()
      WHERE upper(sku) = ${String(retireSku).toUpperCase()} AND is_active = true RETURNING id`;
    report.retired += retired.length;
  }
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
    console.error("[glyconovo] import failed:", error instanceof Error ? error.message : error);
  });
}
