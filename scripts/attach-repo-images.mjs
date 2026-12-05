#!/usr/bin/env node
/**
 * Attach repo-hosted product photos that are missing from the database.
 *
 * db/migrations/0005_bulk_product_images.sql adds the Bulk Supply structures in
 * public/images/products/, but that migration never reached the live database,
 * so the NAG and L-Fucose bulk pages have been falling back to the GlycoDepot
 * logo. This applies the manifest below instead, which works whether or not the
 * migration was ever run, and keeps working when more photos are added there.
 *
 * Rules:
 *  - A product keeps any photo a human attached: nothing is written when the
 *    product already has an image that is not the logo stand-in.
 *  - Re-running is a no-op, so it is safe from `prebuild` on every deploy.
 *  - Without DATABASE_URL it logs and exits 0; a catalogue fill must never
 *    break a deployment.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST = path.join(ROOT, "lib", "data", "repo-product-images.json");
const PUBLIC_DIR = path.join(ROOT, "public");
const LOGO_SRC = "/Glycodepot_Logo.jpeg";

const log = (...args) => console.log("[repo-images]", ...args);

function describe(error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return `${code ? `${code} ` : ""}${error instanceof Error ? error.message : String(error)}`;
}

export async function attachRepoImages(sql) {
  const entries = JSON.parse(await fs.readFile(MANIFEST, "utf-8"));
  // Entries address a product by admin id when we have one, by slug for the
  // legacy rows (whose id is theirs alone), or by catalogue number.
  const byProduct = new Map();
  for (const entry of entries) {
    const key = entry.productId
      ? `id:${entry.productId}`
      : entry.slug
        ? `slug:${entry.slug}`
        : `sku:${entry.sku}`;
    const list = byProduct.get(key) ?? [];
    list.push(entry);
    byProduct.set(key, list);
  }

  const report = { attached: 0, skipped: 0, missingProducts: [], missingFiles: [] };
  for (const [key, photos] of byProduct) {
    for (const photo of photos) {
      await fs.access(path.join(PUBLIC_DIR, photo.src)).catch(() => report.missingFiles.push(photo.src));
    }
    const [kind, value] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    const found =
      kind === "id"
        ? await sql`SELECT id FROM products WHERE id = ${value}`
        : kind === "slug"
          ? await sql`SELECT id FROM products WHERE slug = ${value}`
          : // Legacy rows keep their catalogue number in attributes, not in sku.
            await sql`SELECT id FROM products
              WHERE upper(sku) = ${value.toUpperCase()} OR upper(attributes->>'SKU') = ${value.toUpperCase()}
              LIMIT 1`;
    if (!found.length) {
      report.missingProducts.push(value);
      continue;
    }
    const productId = String(found[0].id);
    const existing = (await sql`SELECT src FROM product_images WHERE product_id = ${productId}`).map((row) =>
      String(row.src),
    );
    const curated = existing.some((src) => src !== LOGO_SRC);
    if (curated) {
      report.skipped += photos.length;
      continue;
    }
    for (const photo of photos.sort((a, b) => a.position - b.position)) {
      // WHERE NOT EXISTS holds with or without the (product_id, src) index.
      await sql`INSERT INTO product_images (product_id, src, alt, position)
        SELECT ${productId}, ${photo.src}, ${photo.alt}, ${photo.position}
        WHERE NOT EXISTS (
          SELECT 1 FROM product_images WHERE product_id = ${productId} AND src = ${photo.src}
        )`;
      report.attached += 1;
    }
    // The logo row was only a stand-in until the photo existed.
    if (existing.includes(LOGO_SRC)) {
      await sql`DELETE FROM product_images WHERE product_id = ${productId} AND src = ${LOGO_SRC}`;
    }
  }
  return report;
}

async function main() {
  const entries = JSON.parse(await fs.readFile(MANIFEST, "utf-8"));
  log(`${entries.length} repo photos in the manifest`);
  if (!process.env.DATABASE_URL) {
    log("DATABASE_URL is not set — skipping (nothing was written)");
    return;
  }
  const { neon } = await import("@neondatabase/serverless");
  const report = await attachRepoImages(neon(process.env.DATABASE_URL));
  log(
    `attached ${report.attached}, skipped ${report.skipped} already curated, ` +
      `${report.missingProducts.length} unknown products, ${report.missingFiles.length} missing files`,
  );
  if (report.missingProducts.length) log(`unknown product ids: ${report.missingProducts.join(", ")}`);
  if (report.missingFiles.length) log(`files not in public/: ${report.missingFiles.join(", ")}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // Never fail the build over a catalogue fill; the log is the alert.
    console.error("[repo-images] attach failed:", describe(error));
  });
}
