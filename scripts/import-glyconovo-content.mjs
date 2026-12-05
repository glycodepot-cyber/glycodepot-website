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
 *   public/products/glyconovo/*.jpg  → the files those rows point at
 *
 * The images ship with the repository instead of Vercel Blob: the deployment
 * then needs no read-write token, nothing is hotlinked from the supplier, and
 * the files are served as ordinary static assets. next.config sets
 * images.unoptimized, so this also costs no Image Optimization requests.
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
const PUBLIC_IMAGE_DIR = path.join(ROOT, "public", "products", "glyconovo");
const IMAGE_SRC_PREFIX = "/products/glyconovo";
const SKU_PREFIX = "GDA-30-SUP-";
const LOGO_SRC = "/Glycodepot_Logo.jpeg";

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
      `WARNING ${missing.length} manifest images are absent from public/products/glyconovo: ${missing.slice(0, 5).join(", ")}`,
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
  const products = await sql`SELECT id, upper(sku) AS sku, description FROM products
    WHERE upper(sku) LIKE ${`${SKU_PREFIX}%`}`;
  const productBySku = new Map(products.map((product) => [String(product.sku), product]));
  log(`matched ${productBySku.size} ${SKU_PREFIX}* products in the database`);

  let copyWritten = 0;
  let copyKept = 0;
  const copyMissing = [];
  for (const row of copyRows) {
    const product = productBySku.get(row.sku.toUpperCase());
    if (!product) {
      copyMissing.push(row.sku);
      continue;
    }
    if (!isPlaceholderCopy(product.description)) {
      copyKept += 1;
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
    copyWritten += 1;
  }
  log(`copy: ${copyWritten} written, ${copyKept} already edited (kept), ${copyMissing.length} SKUs not found`);

  const existing = await sql`SELECT product_id, src FROM product_images`;
  const imagesByProduct = new Map();
  for (const image of existing) {
    const list = imagesByProduct.get(image.product_id) ?? [];
    list.push(String(image.src));
    imagesByProduct.set(image.product_id, list);
  }

  let imagesAdded = 0;
  let imagesSkipped = 0;
  const touched = new Set();
  for (const entry of [...entries].sort((a, b) => a.position - b.position)) {
    const product = productBySku.get(entry.sku.toUpperCase());
    if (!product) continue;
    const src = `${IMAGE_SRC_PREFIX}/${entry.filename}`;
    const attached = imagesByProduct.get(product.id) ?? [];
    // A photo someone attached by hand (in /admin/products or the Blob uploader)
    // outranks the scraped set, and mixing the two would collide on position.
    const curated = attached.some((existing) => existing !== LOGO_SRC && !existing.startsWith(`${IMAGE_SRC_PREFIX}/`));
    if (curated || attached.includes(src)) {
      imagesSkipped += 1;
      continue;
    }
    await sql`INSERT INTO product_images (product_id, src, alt, position)
      VALUES (${product.id}, ${src}, ${entry.alt}, ${entry.position})
      ON CONFLICT (product_id, src) DO NOTHING`;
    touched.add(product.id);
    imagesAdded += 1;
  }

  // The logo row was only a stand-in until the supplier photo existed.
  let logosRemoved = 0;
  for (const productId of touched) {
    if (!(imagesByProduct.get(productId) ?? []).includes(LOGO_SRC)) continue;
    const removed = await sql`DELETE FROM product_images
      WHERE product_id = ${productId} AND src = ${LOGO_SRC} RETURNING id`;
    logosRemoved += removed.length;
  }

  log(`images: ${imagesAdded} attached, ${imagesSkipped} already present, ${logosRemoved} logo placeholders removed`);
  return { copyWritten, copyKept, copyMissing, imagesAdded, imagesSkipped, logosRemoved };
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
