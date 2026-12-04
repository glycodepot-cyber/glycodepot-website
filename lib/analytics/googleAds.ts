/**
 * Google Ads and GA4 tags are managed in GlycoDepot's own Google Tag Manager
 * container (GTM-PZ87BD3K), not in this codebase. The site only pushes events
 * to the dataLayer (lib/analytics/dataLayer.ts); GTM maps them:
 *
 *   dataLayer event  →  GA4 event (G-6KB9YWBEND)  +  Google Ads conversion (AW-11409763010)
 *   RFQ_Submit       →  generate_lead              +  "Submit lead form"           D-zcCMnJ2OEcEMLVzMAq
 *   Purchase         →  purchase                   +  "Purchase for GlycoDepot"    sti5CJ_czYsbEMLVzMAq
 *   Add_To_Cart      →  add_to_cart                +  "Add to cart for GlycoDepot" 1h5YCPyt0osbEMLVzMAq
 *   Add_To_Quote     →  add_to_quote               +  "Add to quote list"          eDKBCOuih78dEMLVzMAq
 *   High_Intent_Visit →  high_intent_visit
 *   Quote_Page_View  →  quote_page_view
 *
 * Every conversion event carries `transaction_id` so Google Ads de-duplicates
 * repeats. Lead, cart and quote-list conversions send no value on purpose: the
 * conversion actions' own default values apply ($50 lead, $5 micro-conversions).
 */
export const GOOGLE_ADS_ID = "AW-11409763010";

/** A one-off id for events that have no natural record id (cart/quote-list adds). */
export function newEventId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}
