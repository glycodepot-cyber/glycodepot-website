// Shape of the JSON GlycoDepot posts to the CRM webhook for every quote request
// and order. Pure so it can be unit-tested; delivery lives in ./webhook.ts.
//
// Many CRM automations cannot loop over arrays, so the first vendor draft that
// has a recipient is also flattened into top-level vendor_* fields. Requests
// with drafts for several vendors list them all in vendor_requests.

import type { SalesPayload } from "./client";

export type CrmWebhookEvent = ReturnType<typeof crmWebhookEvent>;

export function crmWebhookEvent(
  row: { id: string; version: number; created_at: string | Date },
  payload: SalesPayload,
  siteUrl = "https://www.glycodepot.com",
) {
  const base = siteUrl.replace(/\/$/, "");
  const event =
    payload.kind === "quote" ? "quote.received" : payload.paid ? "order.paid" : "order.created";
  const drafts = payload.vendorRequests ?? [];
  const first = drafts.find((d) => d.ready) ?? null;
  return {
    event,
    id: row.id,
    reference: payload.reference,
    version: row.version,
    created_at: new Date(row.created_at).toISOString(),
    kind: payload.kind,
    paid: payload.paid,
    order_number: payload.orderDetails?.orderNumber ?? null,
    value: payload.value ?? null,
    customer: {
      name: payload.name,
      email: payload.email,
      phone: payload.phone ?? null,
      company: payload.company ?? null,
    },
    product_details: payload.productDetails,
    notes: payload.notes ?? null,
    quote: payload.quoteDetails ?? null,
    order: payload.orderDetails ?? null,
    admin_url:
      payload.kind === "quote"
        ? `${base}/admin/quotes/${row.id}`
        : `${base}/admin/orders/${payload.reference}`,
    has_vendor_requests: drafts.length > 0,
    vendor_request_count: drafts.length,
    vendor_requests: drafts.map((d) => ({
      vendor_id: d.vendorId,
      vendor_company: d.vendorCompany,
      to: d.to,
      cc: d.cc,
      subject: d.subject,
      body: d.body,
      ready: d.ready,
      items: d.items,
    })),
    vendor_company: first?.vendorCompany ?? null,
    vendor_email: first?.to ?? null,
    vendor_cc: first ? first.cc.join(", ") : null,
    vendor_subject: first?.subject ?? null,
    vendor_body: first?.body ?? null,
  };
}
