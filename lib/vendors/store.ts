import "server-only";

import { getDb } from "@/lib/db";
import { ensureVendorSchema } from "./schema";

export type Vendor = {
  id: string;
  slug: string;
  name: string;
  legal_name: string | null;
  contact_name: string | null;
  contact_email: string | null;
  cc_emails: string | null;
  phone: string | null;
  website: string | null;
  country: string | null;
  status: "active" | "paused";
  notes: string | null;
  /** Internal number the team uses ("A31"); optional. */
  code: string | null;
  product_count: number;
  active_count: number;
};

export type VendorInput = {
  name: string;
  legalName?: string;
  contactName?: string;
  contactEmail?: string;
  ccEmails?: string;
  phone?: string;
  website?: string;
  country?: string;
  status?: "active" | "paused";
  notes?: string;
  code?: string;
};

/** Pseudo-vendor value used in filters and selects for GlycoDepot-owned products. */
export const ADMIN_OWNER = "admin";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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

function cleanEmails(input: VendorInput) {
  const contactEmail = blank(input.contactEmail)?.toLowerCase() ?? null;
  if (contactEmail && !EMAIL.test(contactEmail)) throw new Error("Enter a valid purchasing email.");
  const cc = (input.ccEmails ?? "")
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const bad = cc.find((e) => !EMAIL.test(e));
  if (bad) throw new Error(`Invalid CC email: ${bad}`);
  return { contactEmail, ccEmails: cc.length ? cc.join(", ") : null };
}

export async function listVendors(): Promise<Vendor[]> {
  await ensureVendorSchema();
  const sql = getDb();
  const rows = await sql`
    SELECT v.*,
      (SELECT count(*)::int FROM products p WHERE p.vendor_id = v.id) AS product_count,
      (SELECT count(*)::int FROM products p WHERE p.vendor_id = v.id AND p.is_active) AS active_count
    FROM vendors v ORDER BY v.name`;
  return rows as Vendor[];
}

export async function getVendor(id: string): Promise<Vendor | null> {
  await ensureVendorSchema();
  const sql = getDb();
  const rows = await sql`
    SELECT v.*,
      (SELECT count(*)::int FROM products p WHERE p.vendor_id = v.id) AS product_count,
      (SELECT count(*)::int FROM products p WHERE p.vendor_id = v.id AND p.is_active) AS active_count
    FROM vendors v WHERE v.id = ${id} LIMIT 1`;
  return (rows[0] as Vendor | undefined) ?? null;
}

export async function createVendor(input: VendorInput): Promise<string> {
  await ensureVendorSchema();
  const { contactEmail, ccEmails } = cleanEmails(input);
  const sql = getDb();
  const base = slugify(input.name);
  const taken = await sql`SELECT slug FROM vendors WHERE slug = ${base} OR slug LIKE ${`${base}-%`}`;
  const used = new Set(taken.map((row) => String(row.slug)));
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  const id = `vnd_${slug.replace(/-/g, "_")}`;
  await sql`INSERT INTO vendors (id, slug, name, legal_name, contact_name, contact_email, cc_emails, phone, website, country, status, notes, code)
    VALUES (${id}, ${slug}, ${input.name.trim()}, ${blank(input.legalName)}, ${blank(input.contactName)},
            ${contactEmail}, ${ccEmails}, ${blank(input.phone)}, ${blank(input.website)},
            ${blank(input.country)}, ${input.status ?? "active"}, ${blank(input.notes)}, ${blank(input.code)}`;
  return id;
}

export async function updateVendor(id: string, input: VendorInput): Promise<void> {
  await ensureVendorSchema();
  const { contactEmail, ccEmails } = cleanEmails(input);
  const sql = getDb();
  await sql`UPDATE vendors SET name = ${input.name.trim()}, legal_name = ${blank(input.legalName)},
      contact_name = ${blank(input.contactName)}, contact_email = ${contactEmail}, cc_emails = ${ccEmails},
      phone = ${blank(input.phone)}, website = ${blank(input.website)}, country = ${blank(input.country)},
      status = ${input.status ?? "active"}, notes = ${blank(input.notes)}, code = ${blank(input.code)},
      updated_at = now()
    WHERE id = ${id}`;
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

export async function listVendorProducts(vendorId: string) {
  await ensureVendorSchema();
  const sql = getDb();
  return sql`SELECT p.id, p.name, p.sku, p.is_active, p.attributes->>'Supplier catalog number' AS supplier_sku,
      c.name AS category_name,
      (SELECT count(*)::int FROM product_variants v WHERE v.product_id = p.id) AS variant_count
    FROM products p LEFT JOIN categories c ON c.id = p.primary_category_id
    WHERE p.vendor_id = ${vendorId}
    ORDER BY p.name`;
}
