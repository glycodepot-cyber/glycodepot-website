// Event posted to the CRM webhook when a checkout is abandoned, including a
// ready-to-send follow-up email. Pure, so it can be unit-tested.

/** Customer-facing reference for a checkout before it is paid: "GD-CO-1A2B3C4D". */
export function checkoutRef(orderId: string): string {
  return `GD-CO-${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

export type AbandonedCheckout = {
  id: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  company: string | null;
  country: string | null;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  currency: string;
  createdAt: string | Date;
  abandonedAt: string | Date;
  paymentFailed: boolean;
  items: Array<{ name: string; sku: string | null; quantity: number; unitPriceCents: number }>;
};

const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

export function abandonedFollowUp(c: AbandonedCheckout, recoveryUrl: string | null) {
  const first = c.customerName.trim().split(/\s+/)[0] || "there";
  const lines = c.items.map((i) => `- ${i.quantity} × ${i.name}${i.sku ? ` (${i.sku})` : ""} — ${usd(i.unitPriceCents * i.quantity)}`);
  const subject = c.paymentFailed
    ? "Your GlycoDepot payment didn't go through"
    : "Complete your GlycoDepot order";
  const opening = c.paymentFailed
    ? "Thanks for ordering with GlycoDepot. Your card payment didn't go through, so the order hasn't been placed yet. We've kept everything ready for you:"
    : "Thanks for starting an order with GlycoDepot. Your checkout wasn't completed, so we've kept everything ready for you:";
  const body = [
    `Hi ${first},`,
    "",
    opening,
    "",
    ...lines,
    "",
    `Total: ${usd(c.totalCents)}${c.shippingCents ? ` (including ${usd(c.shippingCents)} shipping)` : ""}`,
    "",
    recoveryUrl ? `Finish your payment securely here:\n${recoveryUrl}` : "Reply to this email and we'll send you a secure payment link.",
    "",
    "If your institution needs a quotation or invoice to pay, or you have a question about the products, just reply to this email and we'll take care of it.",
    "",
    "Best regards,",
    "GlycoDepot Team",
    "www.glycodepot.com · +1 903 304 5926",
  ].join("\n");
  return { subject, body };
}

export function abandonedCheckoutEvent(c: AbandonedCheckout, recoveryUrl: string | null, siteUrl = "https://www.glycodepot.com") {
  const followUp = abandonedFollowUp(c, recoveryUrl);
  return {
    event: "checkout.abandoned" as const,
    id: c.id,
    checkout_ref: checkoutRef(c.id),
    created_at: new Date(c.createdAt).toISOString(),
    abandoned_at: new Date(c.abandonedAt).toISOString(),
    payment_failed: c.paymentFailed,
    customer: { name: c.customerName, email: c.customerEmail, phone: c.customerPhone, company: c.company },
    shipping_country: c.country,
    items: c.items.map((i) => ({
      name: i.name,
      sku: i.sku,
      quantity: i.quantity,
      unit_price: i.unitPriceCents / 100,
      line_total: (i.unitPriceCents * i.quantity) / 100,
    })),
    subtotal: c.subtotalCents / 100,
    shipping: c.shippingCents / 100,
    total: c.totalCents / 100,
    currency: c.currency,
    recovery_url: recoveryUrl,
    admin_url: `${siteUrl.replace(/\/$/, "")}/admin/orders?view=abandoned`,
    followup_subject: followUp.subject,
    followup_body: followUp.body,
  };
}
