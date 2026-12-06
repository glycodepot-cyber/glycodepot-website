// Builds the draft email GlycoDepot sends a vendor when a quote request or a
// paid order contains that vendor's products. Pure (no database, no env) so it
// can be unit-tested and reused by the admin pages and the CRM webhook.
//
// Drafts deliberately carry no end-customer identity: no name, company, email,
// phone or street address. Only products, quantities and destination country.

export type VendorContact = {
  id: string;
  name: string;
  legalName?: string | null;
  contactName?: string | null;
  email?: string | null;
  ccEmails?: string | null;
};

export type VendorLine = {
  vendor: VendorContact;
  name: string;
  /** GlycoDepot SKU. */
  sku?: string | null;
  /** The vendor's own catalogue number. */
  vendorSku?: string | null;
  quantity: number;
  requiresDryIce?: boolean;
  /**
   * Catalogue price on file for this product, printed in the draft only. The
   * storefront shows no price for these listings until the supplier confirms
   * it; the draft asks them to check this figure against their quotation.
   */
  priceNote?: string | null;
};

export type VendorDraft = {
  vendorId: string;
  vendorCompany: string;
  to: string | null;
  cc: string[];
  contactName: string | null;
  subject: string;
  body: string;
  items: Array<{ name: string; sku: string | null; vendorSku: string | null; quantity: number; requiresDryIce: boolean; priceNote: string | null }>;
  /** False when the vendor has no purchasing email yet; the CRM should not send it. */
  ready: boolean;
};

export type DraftContext = {
  kind: "quote" | "order";
  /** Short human reference: quote ref or website order number. */
  reference: string;
  destinationCountry?: string | null;
};

export const GLYCODEPOT_SIGNATURE = [
  "Best regards,",
  "GlycoDepot Procurement",
  "GlycoDepot LLC · www.glycodepot.com",
  "+1 903 304 5926",
].join("\n");

/** "GD-RFQ-1A2B3C4D" from a quote UUID. */
export function quoteReference(id: string): string {
  return `GD-RFQ-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

function itemLine(item: VendorDraft["items"][number], index: number): string {
  const ids = [
    item.vendorSku ? `Your cat. no. ${item.vendorSku}` : null,
    item.sku ? `our ref. ${item.sku}` : null,
  ].filter(Boolean).join(", ");
  const price = item.priceNote
    ? `\n   Catalogue price on file: ${item.priceNote} — please confirm`
    : "";
  const extra = item.requiresDryIce ? "\n   Cold chain / dry ice shipment required" : "";
  return `${index + 1}. ${item.name}${ids ? ` (${ids})` : ""}\n   Quantity: ${item.quantity}${price}${extra}`;
}

function draftFor(vendor: VendorContact, lines: VendorLine[], ctx: DraftContext): VendorDraft {
  const items = lines.map((l) => ({
    name: l.name,
    sku: l.sku ?? null,
    vendorSku: l.vendorSku ?? null,
    quantity: l.quantity,
    requiresDryIce: Boolean(l.requiresDryIce),
    priceNote: l.priceNote?.trim() || null,
  }));
  const company = vendor.legalName || vendor.name;
  const greeting = vendor.contactName?.trim() ? `Dear ${vendor.contactName.trim()},` : `Dear ${vendor.name} team,`;
  const count = `${items.length} item${items.length === 1 ? "" : "s"}`;
  const destination = ctx.destinationCountry?.trim() ? `Destination country: ${ctx.destinationCountry.trim()}\n` : "";
  const list = items.map(itemLine).join("\n");

  const subject =
    ctx.kind === "quote"
      ? `Quotation request ${ctx.reference} — ${count} — GlycoDepot`
      : `Purchase request for GlycoDepot order ${ctx.reference} — ${count}`;

  const body =
    ctx.kind === "quote"
      ? [
          greeting,
          "",
          `GlycoDepot has a customer enquiry for the following ${vendor.name} product${items.length === 1 ? "" : "s"}. Could you please send your quotation with price, pack size, current availability, lead time and an all-in price including shipping for each line?`,
          "",
          list,
          "",
          `${destination}Our reference: ${ctx.reference}`,
          "",
          "Please also note any shipping conditions (cold chain), minimum order quantities, and whether a CoA is available for the current lot.",
          "",
          GLYCODEPOT_SIGNATURE,
        ].join("\n")
      : [
          greeting,
          "",
          `GlycoDepot has received a confirmed order that includes the following ${vendor.name} product${items.length === 1 ? "" : "s"}. Please confirm availability and lead time, and send a proforma invoice for:`,
          "",
          list,
          "",
          `${destination}Our reference: ${ctx.reference}`,
          "",
          "We will send our purchase order and shipping instructions once you confirm.",
          "",
          GLYCODEPOT_SIGNATURE,
        ].join("\n");

  const cc = (vendor.ccEmails ?? "").split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
  const to = vendor.email?.trim() || null;
  return { vendorId: vendor.id, vendorCompany: company, to, cc, contactName: vendor.contactName ?? null, subject, body, items, ready: Boolean(to) };
}

/** One draft per vendor, in the order vendors first appear in the lines. */
export function buildVendorDrafts(lines: VendorLine[], ctx: DraftContext): VendorDraft[] {
  const groups = new Map<string, { vendor: VendorContact; lines: VendorLine[] }>();
  for (const line of lines) {
    if (!line.vendor?.id || line.quantity < 1) continue;
    const group = groups.get(line.vendor.id) ?? { vendor: line.vendor, lines: [] };
    group.lines.push(line);
    groups.set(line.vendor.id, group);
  }
  return [...groups.values()].map((g) => draftFor(g.vendor, g.lines, ctx));
}
