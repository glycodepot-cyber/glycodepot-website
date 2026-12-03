import "server-only";

import { getDb } from "@/lib/db";
import { invalidateDatabaseCatalog } from "@/lib/cart/database";
import { ensureVendorSchema } from "./schema";

export type Vendor = {
  id: string;
  slug: string;
  name: string;
  legal_name: string | null;
  contact_name: string | null;
  contact_email: string | null;
  phone: string | null;
  website: string | null;
  country: string | null;
  status: "active" | "paused";
  notes: string | null;
  product_count: number;
  active_count: number;
  user_count: number;
};

export type VendorInput = {
  name: string;
  legalName?: string;
  contactName?: string;
  contactEmail?: string;
  phone?: string;
  website?: string;
  country?: string;
  status?: "active" | "paused";
  notes?: string;
};

/** Pseudo-vendor value used in filters and selects for GlycoDepot-owned products. */
export const ADMIN_OWNER = "admin";

const blank = (value?: string) => (value?.trim() ? value.trim() : null);

export function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "vendor"
  );
}

export async function listVendors(): Promise<Vendor[]> {
  await ensureVendorSchema();
  const sql = getDb();
  const rows = await sql`
    SELECT v.*,
      (SELECT count(*)::int FROM products p WHERE p.vendor_id = v.id) AS product_count,
      (SELECT count(*)::int FROM products p WHERE p.vendor_id = v.id AND p.is_active) AS active_count,
      (SELECT count(*)::int FROM vendor_users u WHERE u.vendor_id = v.id) AS user_count
    FROM vendors v ORDER BY v.name`;
  return rows as Vendor[];
}

export async function getVendor(id: string): Promise<Vendor | null> {
  await ensureVendorSchema();
  const sql = getDb();
  const rows = await sql`
    SELECT v.*,
      (SELECT count(*)::int FROM products p WHERE p.vendor_id = v.id) AS product_count,
      (SELECT count(*)::int FROM products p WHERE p.vendor_id = v.id AND p.is_active) AS active_count,
      (SELECT count(*)::int FROM vendor_users u WHERE u.vendor_id = v.id) AS user_count
    FROM vendors v WHERE v.id = ${id} LIMIT 1`;
  return (rows[0] as Vendor | undefined) ?? null;
}

export async function createVendor(input: VendorInput): Promise<string> {
  await ensureVendorSchema();
  const sql = getDb();
  const base = slugify(input.name);
  const taken = await sql`SELECT slug FROM vendors WHERE slug = ${base} OR slug LIKE ${`${base}-%`}`;
  const used = new Set(taken.map((row) => String(row.slug)));
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  const id = `vnd_${slug.replace(/-/g, "_")}`;
  await sql`INSERT INTO vendors (id, slug, name, legal_name, contact_name, contact_email, phone, website, country, status, notes)
    VALUES (${id}, ${slug}, ${input.name.trim()}, ${blank(input.legalName)}, ${blank(input.contactName)},
            ${blank(input.contactEmail)?.toLowerCase() ?? null}, ${blank(input.phone)}, ${blank(input.website)},
            ${blank(input.country)}, ${input.status ?? "active"}, ${blank(input.notes)})`;
  return id;
}

export async function updateVendor(id: string, input: VendorInput): Promise<void> {
  await ensureVendorSchema();
  const sql = getDb();
  await sql`UPDATE vendors SET name = ${input.name.trim()}, legal_name = ${blank(input.legalName)},
      contact_name = ${blank(input.contactName)}, contact_email = ${blank(input.contactEmail)?.toLowerCase() ?? null},
      phone = ${blank(input.phone)}, website = ${blank(input.website)}, country = ${blank(input.country)},
      status = ${input.status ?? "active"}, notes = ${blank(input.notes)}, updated_at = now()
    WHERE id = ${id}`;
}

export async function listVendorUsers(vendorId: string) {
  await ensureVendorSchema();
  const sql = getDb();
  return sql`SELECT email, name, created_at FROM vendor_users WHERE vendor_id = ${vendorId} ORDER BY email`;
}

export async function addVendorUser(vendorId: string, email: string, name?: string): Promise<void> {
  await ensureVendorSchema();
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error("Enter a valid email address.");
  const sql = getDb();
  const existing = await sql`SELECT vendor_id FROM vendor_users WHERE email = ${normalized}`;
  if (existing.length && existing[0].vendor_id !== vendorId) {
    throw new Error("That email already has access to another vendor.");
  }
  await sql`INSERT INTO vendor_users (email, vendor_id, name) VALUES (${normalized}, ${vendorId}, ${blank(name)})
    ON CONFLICT (email) DO UPDATE SET name = excluded.name`;
}

export async function removeVendorUser(vendorId: string, email: string): Promise<void> {
  await ensureVendorSchema();
  const sql = getDb();
  await sql`DELETE FROM vendor_users WHERE vendor_id = ${vendorId} AND email = ${email.toLowerCase()}`;
}

/** The vendor a sign-in email belongs to, if any (paused vendors included). */
export async function vendorForEmail(email: string): Promise<Vendor | null> {
  await ensureVendorSchema();
  const sql = getDb();
  const rows = await sql`SELECT vendor_id FROM vendor_users WHERE email = ${email.toLowerCase()} LIMIT 1`;
  return rows[0] ? getVendor(String(rows[0].vendor_id)) : null;
}

/**
 * Moves products to a vendor, or back to GlycoDepot with ADMIN_OWNER / null.
 * The free-text supplier label follows the vendor so exports stay consistent.
 */
export async function assignProductsToVendor(productIds: string[], vendorId: string | null): Promise<void> {
  if (!productIds.length) return;
  await ensureVendorSchema();
  const sql = getDb();
  const owner = vendorId && vendorId !== ADMIN_OWNER ? vendorId : null;
  if (owner) {
    const vendor = await getVendor(owner);
    if (!vendor) throw new Error("Unknown vendor.");
    await sql`UPDATE products SET vendor_id = ${owner}, vendor = ${vendor.legal_name ?? vendor.name}, updated_at = now()
      WHERE id = ANY(${productIds})`;
  } else {
    await sql`UPDATE products SET vendor_id = NULL, updated_at = now() WHERE id = ANY(${productIds})`;
  }
}

/* ---------- Vendor dashboard (always scoped by vendor id) ---------- */

export async function getVendorSummary(vendorId: string) {
  await ensureVendorSchema();
  const sql = getDb();
  const rows = await sql`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE is_active)::int AS active,
      count(*) FILTER (WHERE NOT is_active)::int AS hidden,
      count(*) FILTER (WHERE is_rfq)::int AS rfq,
      max(vendor_updated_at) AS last_edit
    FROM products WHERE vendor_id = ${vendorId}`;
  return rows[0] as { total: number; active: number; hidden: number; rfq: number; last_edit: string | null };
}

export async function listVendorProducts(vendorId: string, search = "") {
  await ensureVendorSchema();
  const sql = getDb();
  const q = `%${search.trim()}%`;
  return sql`SELECT p.id, p.name, p.sku, p.unit, p.is_active, p.is_rfq, p.price_cents, p.stock_quantity,
      p.vendor_updated_at, c.name AS category_name,
      (SELECT count(*)::int FROM product_variants v WHERE v.product_id = p.id) AS variant_count
    FROM products p LEFT JOIN categories c ON c.id = p.primary_category_id
    WHERE p.vendor_id = ${vendorId}
      AND (${search.trim() === ""} OR p.name ILIKE ${q} OR p.sku ILIKE ${q})
    ORDER BY p.name`;
}

export async function getVendorProduct(vendorId: string, productId: string) {
  await ensureVendorSchema();
  const sql = getDb();
  const [products, variants] = await Promise.all([
    sql`SELECT p.id, p.name, p.slug, p.sku, p.short_description, p.description, p.unit, p.stock_quantity,
        p.is_active, p.is_rfq, p.tags, p.attributes, p.vendor_updated_at, c.name AS category_name, c.slug AS category_slug
      FROM products p LEFT JOIN categories c ON c.id = p.primary_category_id
      WHERE p.id = ${productId} AND p.vendor_id = ${vendorId} LIMIT 1`,
    sql`SELECT v.id, v.sku, v.name, v.price_cents, v.compare_at_price_cents, v.stock_quantity, v.is_active
      FROM product_variants v JOIN products p ON p.id = v.product_id
      WHERE v.product_id = ${productId} AND p.vendor_id = ${vendorId} ORDER BY v.name, v.id`,
  ]);
  return products[0] ? { product: products[0], variants } : null;
}

export type VendorProductUpdate = {
  shortDescription: string;
  description: string;
  unit: string;
  stockQuantity: number;
  tags: string[];
  variants: Array<{ id: string; name: string; sku: string; priceCents: number | null; compareAtPriceCents: number | null; stockQuantity: number; isActive: boolean }>;
  deleteVariantIds: string[];
};

/**
 * Vendor edits: copy, pack sizes, prices and stock. Name, SKU, URL, categories,
 * SEO and storefront visibility stay with GlycoDepot staff.
 */
export async function updateVendorProduct(vendorId: string, productId: string, input: VendorProductUpdate): Promise<void> {
  await ensureVendorSchema();
  const sql = getDb();
  const owned = await sql`SELECT id FROM products WHERE id = ${productId} AND vendor_id = ${vendorId}`;
  if (!owned.length) throw new Error("Product not found for this vendor.");
  await sql`UPDATE products SET short_description = ${input.shortDescription || null}, description = ${input.description || null},
      unit = ${input.unit || null}, stock_quantity = ${input.stockQuantity}, tags = ${input.tags},
      vendor_updated_at = now(), updated_at = now()
    WHERE id = ${productId} AND vendor_id = ${vendorId}`;
  if (input.deleteVariantIds.length) {
    await sql`DELETE FROM product_variants WHERE product_id = ${productId} AND id = ANY(${input.deleteVariantIds})`;
  }
  for (const v of input.variants) {
    if (v.id) {
      await sql`UPDATE product_variants SET name = ${v.name || null}, sku = ${v.sku || null}, price_cents = ${v.priceCents},
          compare_at_price_cents = ${v.compareAtPriceCents}, stock_quantity = ${v.stockQuantity}, is_active = ${v.isActive},
          updated_at = now()
        WHERE id = ${v.id} AND product_id = ${productId}`;
    } else {
      await sql`INSERT INTO product_variants (id, product_id, name, sku, price_cents, compare_at_price_cents, stock_quantity, is_active, attributes)
        VALUES (${crypto.randomUUID()}, ${productId}, ${v.name || null}, ${v.sku || null}, ${v.priceCents}, ${v.compareAtPriceCents},
                ${v.stockQuantity}, ${v.isActive}, '{}'::jsonb)`;
    }
  }
  invalidateDatabaseCatalog();
}
