/**
 * Upload the GlycoNovo product images to Vercel Blob and point the imported
 * GlycoNovo listings at them.
 *
 * The admin import (app/admin/products/import-new) creates quote-only listings
 * and gives each one /Glycodepot_Logo.jpeg as a placeholder image. Nothing else
 * fills in real images, and the catalogue's old *.supabase.co URLs render as
 * placeholders too (see the guard in lib/cart/client.ts). So this does two jobs:
 *
 *   1. uploads every JPEG in --dir to Blob under product-photos/ (a neutral
 *      key: the file path is public in the image URL)
 *   2. replaces the placeholder product_images rows of SKUs GDA-30-SUP-* with
 *      those Blob URLs, main image first, then data1..N in position order
 *
 * Matching is by filename prefix: <SUPPLIER_CATALOG_NUMBER>-main.jpg and
 * <SUPPLIER_CATALOG_NUMBER>-dataN.jpg. The supplier→GlycoDepot SKU mapping is
 * read from the import CSV, so uploads and listings cannot drift apart.
 *
 * Usage, from the repo root:
 *
 *   BLOB_READ_WRITE_TOKEN=... DATABASE_URL=... \
 *     node scripts/import-glyconovo-images.mjs --dir=images            # dry run
 *   BLOB_READ_WRITE_TOKEN=... DATABASE_URL=... \
 *     node scripts/import-glyconovo-images.mjs --dir=images --apply    # writes
 *
 * Safe to re-run: uploads use addRandomSuffix:false, so the same filename
 * overwrites the same Blob object, and the image rows are replaced per product.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { put } from "@vercel/blob";
import { neon } from "@neondatabase/serverless";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const dirArg = args.find((a) => a.startsWith("--dir="))?.split("=")[1] ?? "images";
const IMAGES_DIR = path.resolve(dirArg);
const CSV_PATH = path.resolve("docs/glyconovo-import-draft.csv");
const MAP_PATH = path.resolve("scripts/glyconovo-image-urls.json");
const SKU_PREFIX = "GDA-30-SUP-";

const token = process.env.BLOB_READ_WRITE_TOKEN;
const databaseUrl = process.env.DATABASE_URL;
if (!token) {
  console.error("❌  BLOB_READ_WRITE_TOKEN is not set.");
  process.exit(1);
}
if (!fs.existsSync(IMAGES_DIR)) {
  console.error(`❌  Image directory not found: ${IMAGES_DIR}`);
  process.exit(1);
}

// ── supplier catalog number → GlycoDepot SKU, from the import CSV ─────────────
// Quote-aware like the admin importer's parser: the supplier column contains
// commas ("GlycoNovo Technologies Co., Ltd."), so a plain split would misalign.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  if (quoted) throw new Error("Unclosed quoted CSV value");
  return rows;
}

// Two supplier quirks this has to survive:
//   • Chitosan lists two catalogs on one row ("C-CHITOSAN97; C-CHITOSAN99"), so
//     the supplier column is split into tokens and each one maps to the same SKU.
//   • The Konjac row carries a typo ("CA-HEPPIM-250MG") while its images are
//     named C-HEPPIM-250MG-*; the alias below bridges the two without renaming
//     the supplier's own catalog number in the listing.
const IMAGE_PREFIX_ALIASES = { "C-HEPPIM-250MG": "CA-HEPPIM-250MG" };

const records = parseCsv(fs.readFileSync(CSV_PATH, "utf8"));
const headers = records.shift().map((h) => h.trim().replace(/^\uFEFF/, ""));
const col = (name) => headers.indexOf(name);
const supplierToSku = new Map();
for (const cells of records) {
  const supplier = cells[col("supplier_catalog_number")]?.trim();
  const sku = cells[col("glycodepot_catalog_number")]?.trim();
  if (!supplier || !sku) continue;
  if (!sku.startsWith(SKU_PREFIX)) throw new Error(`Unexpected SKU in CSV: ${sku}`);
  for (const token of supplier.split(/[;|]/).map((t) => t.trim()).filter(Boolean)) {
    supplierToSku.set(token, sku);
  }
}

/** SKU for an image filename prefix, following the documented alias. */
function skuForImagePrefix(prefix) {
  return supplierToSku.get(prefix) ?? supplierToSku.get(IMAGE_PREFIX_ALIASES[prefix] ?? "") ?? null;
}
console.log(`📄  ${supplierToSku.size} supplier→SKU mappings from ${path.basename(CSV_PATH)}`);

// ── group image files by supplier catalog number ──────────────────────────────
const pattern = /^(.+?)-(main|data\d+)\.jpe?g$/i;
const grouped = new Map(); // supplier → { main, data[] }
for (const file of fs.readdirSync(IMAGES_DIR).sort()) {
  const match = pattern.exec(file);
  if (!match) continue;
  const [, supplier, kind] = match;
  if (!grouped.has(supplier)) grouped.set(supplier, { main: null, data: [] });
  const entry = grouped.get(supplier);
  if (kind.toLowerCase() === "main") entry.main = file;
  else entry.data.push({ file, index: Number(kind.slice(4)) });
}
for (const entry of grouped.values()) entry.data.sort((a, b) => a.index - b.index);

const unmapped = [...grouped.keys()].filter((prefix) => !skuForImagePrefix(prefix));
const coveredSkus = new Set(
  [...grouped.keys()].map((prefix) => skuForImagePrefix(prefix)).filter(Boolean),
);
const noImages = [...new Set(supplierToSku.values())].filter((sku) => !coveredSkus.has(sku));
const totalFiles = [...grouped.values()].reduce((n, e) => n + (e.main ? 1 : 0) + e.data.length, 0);
console.log(`🖼   ${totalFiles} images across ${grouped.size} supplier catalogs`);
if (unmapped.length) console.log(`⚠️   images with no CSV row (skipped): ${unmapped.join(", ")}`);
if (noImages.length) console.log(`⚠️   CSV rows with no images: ${noImages.join(", ")}`);

// ── upload ────────────────────────────────────────────────────────────────────
const urlMap = fs.existsSync(MAP_PATH) ? JSON.parse(fs.readFileSync(MAP_PATH, "utf8")) : {};
let uploaded = 0;
const uploadList = [...grouped.entries()]
  .map(([prefix, entry]) => [prefix, entry, skuForImagePrefix(prefix)])
  .filter(([, , sku]) => sku)
  .map(([prefix, entry, sku]) => [prefix, entry, sku]);
for (const [, entry] of uploadList) {
  const files = [...(entry.main ? [entry.main] : []), ...entry.data.map((d) => d.file)];
  for (const file of files) {
    const key = `product-photos/${file}`;
    if (!APPLY) {
      console.log(`   would upload ${file} → ${key}`);
      continue;
    }
    const body = fs.readFileSync(path.join(IMAGES_DIR, file));
    const blob = await put(key, body, {
      access: "public",
      token,
      contentType: "image/jpeg",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    urlMap[file] = blob.url;
    uploaded += 1;
    console.log(`   uploaded ${file} → ${blob.url}`);
  }
}
if (APPLY) {
  fs.writeFileSync(MAP_PATH, `${JSON.stringify(urlMap, null, 2)}\n`);
  console.log(`💾  wrote ${path.basename(MAP_PATH)}`);
}

// ── repoint product_images ────────────────────────────────────────────────────
const rows = [];
for (const [, entry, sku] of uploadList) {
  const files = [...(entry.main ? [entry.main] : []), ...entry.data.map((d) => d.file)];
  files.forEach((file, position) => {
    const src = APPLY ? urlMap[file] : `https://<store>.public.blob.vercel-storage.com/product-photos/${file}`;
    if (APPLY && !src) throw new Error(`No Blob URL recorded for ${file}`);
    rows.push({ sku, src, position, alt: `${sku} product image ${position + 1}` });
  });
}
console.log(`🔗  ${rows.length} image rows to write across ${uploadList.length} products`);

if (!APPLY) {
  console.log("\nDry run complete. Re-run with --apply (BLOB_READ_WRITE_TOKEN and DATABASE_URL required).");
  process.exit(0);
}
if (!databaseUrl) {
  console.error("❌  DATABASE_URL is required to repoint product_images.");
  process.exit(1);
}

const sql = neon(databaseUrl);
const skus = [...supplierToSku.values()];
const found = await sql.query("SELECT id, sku FROM products WHERE sku = ANY($1::text[])", [skus]);
const bySku = new Map(found.map((row) => [row.sku, row.id]));
const missing = skus.filter((sku) => !bySku.has(sku));
if (missing.length) {
  console.error(`❌  ${missing.length} listings do not exist yet: ${missing.join(", ")}`);
  console.error("    Import the CSV at /admin/products/import-new first, then re-run this script.");
  process.exit(1);
}

let productsTouched = 0;
for (const [, entry, sku] of uploadList) {
  const productId = bySku.get(sku);
  const files = [...(entry.main ? [entry.main] : []), ...entry.data.map((d) => d.file)];
  await sql.query("DELETE FROM product_images WHERE product_id = $1", [productId]);
  for (let position = 0; position < files.length; position += 1) {
    await sql.query(
      "INSERT INTO product_images (product_id, src, alt, position) VALUES ($1, $2, $3, $4)",
      [productId, urlMap[files[position]], `${sku} product image ${position + 1}`, position],
    );
  }
  productsTouched += 1;
}
console.log(`✅  uploaded ${uploaded} images; images repointed for ${productsTouched} products`);
