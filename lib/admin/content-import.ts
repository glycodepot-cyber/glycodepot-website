import { put } from "@vercel/blob";
import { invalidateDatabaseCatalog } from "@/lib/cart/database";
import { getDb } from "@/lib/db";
import imageManifest from "@/lib/data/glyconovo-images.json";

export type CopyRow = {
  sku: string;
  shortDescription: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
  focusKeyword: string;
};

type ManifestEntry = { sku: string; filename: string; alt: string; position: number };

const MANIFEST = new Map<string, ManifestEntry>(
  (imageManifest as ManifestEntry[]).map((entry) => [entry.filename, entry]),
);

export function manifestEntry(filename: string): ManifestEntry | undefined {
  return MANIFEST.get(filename);
}

export function manifestSize(): number {
  return MANIFEST.size;
}

/** Write listing copy onto existing products, matched by GlycoDepot SKU. */
export async function updateProductCopy(rows: CopyRow[]) {
  const sql = getDb();
  const skus = [...new Set(rows.map((row) => row.sku))];
  const products = (await sql`SELECT id, sku FROM products WHERE sku = ANY(${skus})`) as Array<{
    id: string;
    sku: string | null;
  }>;
  const idBySku = new Map(products.map((product) => [String(product.sku ?? "").toUpperCase(), String(product.id)]));

  const missing: string[] = [];
  let updated = 0;
  for (const row of rows) {
    const id = idBySku.get(row.sku.toUpperCase());
    if (!id) {
      missing.push(row.sku);
      continue;
    }
    await sql`UPDATE products
      SET short_description=${row.shortDescription || null},
        description=${row.description || null},
        seo_title=${row.seoTitle || null},
        seo_description=${row.seoDescription || null},
        focus_keyword=${row.focusKeyword || null},
        updated_at=now()
      WHERE id=${id}`;
    updated += 1;
  }
  if (updated) invalidateDatabaseCatalog();
  return { updated, missing };
}

/**
 * Upload supplier images to Vercel Blob and attach them to the matching product.
 * The filename decides both the product and the alt text, so the manifest ships
 * with the code and nothing has to be typed into the form.
 */
export async function attachProductImages(files: File[]) {
  const sql = getDb();
  const known = files.flatMap((file) => {
    const entry = MANIFEST.get(file.name);
    return entry ? [{ file, entry }] : [];
  });
  const unmatched = files.filter((file) => !MANIFEST.has(file.name)).map((file) => file.name);

  const skus = [...new Set(known.map(({ entry }) => entry.sku))];
  const products = (await sql`SELECT id, sku FROM products WHERE sku = ANY(${skus})`) as Array<{
    id: string;
    sku: string | null;
  }>;
  const idBySku = new Map(products.map((product) => [String(product.sku ?? "").toUpperCase(), String(product.id)]));

  let uploaded = 0;
  let skipped = 0;
  const failed: string[] = [];
  const touched = new Set<string>();

  for (const { file, entry } of known) {
    const productId = idBySku.get(entry.sku.toUpperCase());
    if (!productId) {
      unmatched.push(file.name);
      continue;
    }
    const existing = (await sql`SELECT id FROM product_images
      WHERE product_id=${productId} AND src LIKE ${`%/${file.name}`} LIMIT 1`) as unknown[];
    if (existing.length) {
      skipped += 1;
      continue;
    }
    try {
      // Neutral Blob key: the URL is public, so it must not name a supplier.
      const blob = await put(`product-photos/${file.name}`, file, {
        access: "public",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: file.type || "image/jpeg",
      });
      await sql`INSERT INTO product_images (product_id, src, alt, position)
        VALUES (${productId}, ${blob.url}, ${entry.alt}, ${entry.position})`;
      touched.add(productId);
      uploaded += 1;
    } catch (error) {
      failed.push(`${file.name}: ${error instanceof Error ? error.message : "upload failed"}`);
    }
  }

  for (const productId of touched) {
    // The logo row is only a stand-in until the supplier photo exists.
    await sql`DELETE FROM product_images WHERE product_id=${productId} AND src='/Glycodepot_Logo.jpeg'`;
  }
  if (uploaded) invalidateDatabaseCatalog();
  return { uploaded, skipped, unmatched, failed };
}
