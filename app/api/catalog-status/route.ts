import { NextResponse } from "next/server";
import { getDb, isDatabaseConfigured } from "@/lib/db";

/**
 * TEMPORARY diagnostic endpoint. Read-only, public catalogue data only, and
 * removed as soon as the GlycoNovo image import is confirmed. It exists because
 * the import runs inside a Vercel build from this workspace, where the build log
 * is not readable, so the only way to see what the run left behind is to ask the
 * database through the deployment itself.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ configured: false }, { status: 503 });
  }
  const sql = getDb();

  const columns = await sql`SELECT column_name, is_nullable, column_default, data_type
    FROM information_schema.columns WHERE table_name = 'product_images' ORDER BY ordinal_position`;
  const sequence = await sql`SELECT last_value, is_called FROM product_images_id_seq`;
  const maxId = await sql`SELECT COALESCE(max(id), 0)::bigint AS max_id FROM product_images`;
  const indexes = await sql`SELECT indexdef FROM pg_indexes WHERE tablename = 'product_images'`;

  const products = await sql`SELECT id, upper(sku) AS sku, description FROM products
    WHERE upper(sku) LIKE 'GDA-30-SUP-%'`;
  const listings = [];
  for (const product of products) {
    const images = await sql`SELECT src, position FROM product_images
      WHERE product_id = ${product.id} ORDER BY position`;
    listings.push({
      sku: product.sku,
      id: product.id,
      descriptionHead: String(product.description ?? "").slice(0, 70),
      images: images.map((image) => `${image.position}:${image.src}`),
    });
  }

  return NextResponse.json(
    { configured: true, columns, sequence, maxId, indexes, listings },
    { headers: { "cache-control": "no-store" } },
  );
}
