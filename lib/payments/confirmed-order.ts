import "server-only";

import { after } from "next/server";
import { getDb } from "@/lib/db";
import { captureWebsiteOrder, drainWebsiteSales, salesSyncEnabled } from "@/lib/crm/sales";
import { markOrderPaid } from "./paid";

export type ConfirmedOrder = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  total: number;
  placedAt: string;
  lines: Array<{ productId: string; variantId?: string; name: string; quantity: number; unitPrice: number; href: string }>;
};

/**
 * Called by the success page once Stripe has verified the payment. Assigns the
 * order number straight away (no waiting for the webhook) and returns what the
 * customer's browser needs for its order history.
 */
export async function confirmPaidOrder(orderId: string, paymentIntentId: string): Promise<ConfirmedOrder | null> {
  const paid = await markOrderPaid(orderId, paymentIntentId);
  if (!paid) return null;
  if (paid.newlyPaid && salesSyncEnabled()) {
    after(async () => {
      try { await captureWebsiteOrder(orderId, true); await drainWebsiteSales(); }
      catch { console.error("[crm] Paid order is saved; CRM delivery is pending"); }
    });
  }
  const sql = getDb();
  const [orders, items] = await Promise.all([
    sql`SELECT customer_name, customer_email, total_cents, created_at FROM orders WHERE id = ${orderId}::uuid`,
    sql`SELECT i.product_id, i.variant_id, i.name, i.quantity, i.unit_price_cents, p.slug, c.slug AS category_slug
      FROM order_items i
      LEFT JOIN products p ON p.id = i.product_id
      LEFT JOIN categories c ON c.id = p.primary_category_id
      WHERE i.order_id = ${orderId}::uuid ORDER BY i.id`,
  ]);
  const order = orders[0];
  if (!order) return null;
  return {
    orderId,
    orderNumber: paid.orderNumber,
    customerName: String(order.customer_name),
    customerEmail: String(order.customer_email),
    total: Number(order.total_cents) / 100,
    placedAt: new Date(String(order.created_at)).toISOString(),
    lines: items.map((i) => ({
      productId: String(i.product_id),
      variantId: i.variant_id ? String(i.variant_id) : undefined,
      name: String(i.name),
      quantity: Number(i.quantity),
      unitPrice: Number(i.unit_price_cents) / 100,
      href: i.slug && i.category_slug ? `/products/${i.category_slug}/${i.slug}` : "/products",
    })),
  };
}
