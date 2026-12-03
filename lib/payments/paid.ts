import "server-only";

import { getDb } from "@/lib/db";
import { ensureOrderSchema } from "./checkout";
import { getStripe } from "./stripe";

/**
 * Marks a checkout paid and gives it its order number. Safe to call from the
 * Stripe webhook, the success page and the abandoned-checkout sweep: the
 * number is assigned once and `newlyPaid` is true only for the first caller.
 */
export async function markOrderPaid(orderId: string, paymentIntentId: string | null) {
  await ensureOrderSchema();
  const sql = getDb();
  const rows = await sql`WITH prev AS (
      SELECT id, status, abandoned_at FROM orders WHERE id = ${orderId}::uuid FOR UPDATE
    )
    UPDATE orders o SET
      status = 'paid',
      order_number = coalesce(o.order_number, nextval('glycodepot_order_number_seq')),
      stripe_payment_intent_id = coalesce(${paymentIntentId}, o.stripe_payment_intent_id),
      recovered_at = CASE WHEN prev.abandoned_at IS NOT NULL AND prev.status <> 'paid' THEN now() ELSE o.recovered_at END,
      updated_at = now()
    FROM prev WHERE o.id = prev.id
    RETURNING o.order_number, prev.status AS previous_status`;
  const row = rows[0] as { order_number: string; previous_status: string } | undefined;
  if (!row) return null;
  const newlyPaid = row.previous_status !== "paid";
  const orderNumber = String(row.order_number);
  if (newlyPaid && paymentIntentId) {
    // Best effort: label the Stripe payment with the real order number.
    await getStripe().paymentIntents
      .update(paymentIntentId, { description: `GlycoDepot order ${orderNumber}`, metadata: { orderNumber } })
      .catch(() => console.error("[stripe] Could not relabel paid order"));
  }
  return { orderNumber, newlyPaid };
}
