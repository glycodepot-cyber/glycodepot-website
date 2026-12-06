import "server-only";

import { getDb } from "@/lib/db";
import { ensureVendorSchema } from "./schema";
import { buildVendorDrafts, type DraftContext, type VendorDraft, type VendorLine } from "./drafts";

export type SoldLine = {
  productId: string | null | undefined;
  name: string;
  sku?: string | null;
  quantity: number;
  requiresDryIce?: boolean;
};

/**
 * Vendor drafts for the vendor-owned lines of a quote request or order.
 * Lines owned by GlycoDepot (no vendor) and paused vendors are skipped.
 * Never throws: a failure here must not block a customer's quote or order.
 */
export async function vendorDraftsFor(lines: SoldLine[], ctx: DraftContext): Promise<VendorDraft[]> {
  try {
    const ids = [...new Set(lines.map((l) => l.productId).filter((id): id is string => Boolean(id)))];
    if (!ids.length) return [];
    await ensureVendorSchema();
    // Attribute keys are case-sensitive in jsonb, and older imports wrote them
    // in lower case, so both spellings are read.
    const rows = await getDb()`SELECT p.id AS product_id,
        COALESCE(p.attributes->>'Supplier catalog number', p.attributes->>'supplier catalog number') AS vendor_sku,
        COALESCE(p.attributes->>'Supplier price', p.attributes->>'supplier price') AS supplier_price,
        v.id, v.name, v.legal_name, v.contact_name, v.contact_email, v.cc_emails
      FROM products p JOIN vendors v ON v.id = p.vendor_id
      WHERE p.id = ANY(${ids}) AND v.status = 'active'`;
    type Row = { product_id: string; vendor_sku: string | null; supplier_price: string | null; id: string; name: string; legal_name: string | null;
      contact_name: string | null; contact_email: string | null; cc_emails: string | null };
    const byProduct = new Map((rows as Row[]).map((r) => [r.product_id, r]));
    const vendorLines: VendorLine[] = [];
    for (const line of lines) {
      const row = line.productId ? byProduct.get(line.productId) : undefined;
      if (!row) continue;
      vendorLines.push({
        vendor: { id: row.id, name: row.name, legalName: row.legal_name, contactName: row.contact_name, email: row.contact_email, ccEmails: row.cc_emails },
        name: line.name,
        sku: line.sku,
        vendorSku: row.vendor_sku,
        quantity: line.quantity,
        requiresDryIce: line.requiresDryIce,
        // Back-office figure from the supplier catalogue; it is in this draft
        // only, never on a customer-facing page.
        priceNote: row.supplier_price,
      });
    }
    return buildVendorDrafts(vendorLines, ctx);
  } catch (error) {
    // Database/driver messages only; they carry no customer data.
    console.error("[vendors] Vendor drafts could not be prepared:", error instanceof Error ? error.message.slice(0, 200) : "unknown error");
    return [];
  }
}
