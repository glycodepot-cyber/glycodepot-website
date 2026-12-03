import "server-only";

import { getDb, isDatabaseConfigured } from "@/lib/db";
import { sendSalesNotification } from "@/lib/email/notifications";
import { captureWebsiteOrder, salesSyncEnabled } from "@/lib/crm/sales";
import { postToCrmWebhook, webhookErrorLabel } from "@/lib/crm/webhook";
import { abandonedCheckoutEvent, type AbandonedCheckout } from "./abandoned-event";
import { checkoutRef } from "./checkout-ref";
import { ensureOrderSchema } from "./checkout";
import { markOrderPaid } from "./paid";
import { recoveryUrl } from "./recovery";
import { getStripe, isStripeConfigured } from "./stripe";

/** Minutes a checkout may sit unpaid before it is treated as abandoned. */
export const ABANDON_AFTER_MINUTES = 30;

/**
 * 1. Checkouts unpaid for 30+ minutes (last 7 days only) are checked against
 *    Stripe. A payment the webhook missed is recorded as a paid order; a
 *    checkout replaced by a newer one from the same email is marked superseded;
 *    the rest become "abandoned".
 * 2. Each abandoned checkout is sent once to the CRM webhook as
 *    "checkout.abandoned" (with a recovery link and a follow-up email draft)
 *    and emailed to the sales inbox. Failed posts retry with backoff.
 */
export async function runAbandonedCheckouts() {
  if (!isDatabaseConfigured() || !isStripeConfigured()) return { abandoned: 0, recovered: 0, notified: 0 };
  await ensureOrderSchema();
  const swept = await sweep();
  const notified = await notify();
  return { ...swept, notified };
}

async function sweep() {
  const sql = getDb();
  const rows = await sql`SELECT id, customer_email, stripe_payment_intent_id, created_at FROM orders
    WHERE status IN ('pending_payment', 'payment_failed') AND abandoned_at IS NULL
      AND stripe_payment_intent_id IS NOT NULL
      AND created_at < now() - ${ABANDON_AFTER_MINUTES} * interval '1 minute'
      AND created_at > now() - interval '7 days'
    ORDER BY created_at LIMIT 20`;
  let abandoned = 0;
  let recovered = 0;
  for (const row of rows as Array<{ id: string; customer_email: string; stripe_payment_intent_id: string; created_at: string }>) {
    let status: string;
    try {
      status = (await getStripe().paymentIntents.retrieve(row.stripe_payment_intent_id)).status;
    } catch {
      continue;
    }
    if (status === "succeeded") {
      await markOrderPaid(row.id, row.stripe_payment_intent_id);
      if (salesSyncEnabled()) await captureWebsiteOrder(row.id, true).catch(() => undefined);
      recovered++;
      continue;
    }
    if (status === "processing") continue;
    const newer = await sql`SELECT 1 FROM orders WHERE customer_email = ${row.customer_email}
      AND id <> ${row.id}::uuid AND created_at > ${row.created_at}
      AND status IN ('pending_payment', 'payment_failed', 'abandoned', 'paid', 'processing', 'shipped', 'completed') LIMIT 1`;
    if (newer.length) {
      await sql`UPDATE orders SET status = 'superseded', abandoned_at = now(), recovery_notified_at = now(), updated_at = now()
        WHERE id = ${row.id}::uuid AND status IN ('pending_payment', 'payment_failed')`;
      continue;
    }
    await sql`UPDATE orders SET status = 'abandoned', abandoned_at = now(), recovery_next_at = now(), updated_at = now()
      WHERE id = ${row.id}::uuid AND status IN ('pending_payment', 'payment_failed')`;
    abandoned++;
  }
  return { abandoned, recovered };
}

type OrderRow = {
  id: string; customer_name: string; customer_email: string; customer_phone: string | null;
  shipping_address: Record<string, unknown> | null; subtotal_cents: number; shipping_cents: number | null;
  total_cents: number; currency: string | null; created_at: string; abandoned_at: string; recovery_attempts: number;
  stripe_payment_intent_id: string | null;
};

async function notify() {
  const sql = getDb();
  const url = process.env.CRM_WEBHOOK_URL?.trim();
  const secret = process.env.CRM_WEBHOOK_SECRET?.trim();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.glycodepot.com";
  const rows = await sql`UPDATE orders SET recovery_attempts = recovery_attempts + 1,
      recovery_next_at = now() + interval '5 minutes'
    WHERE id IN (SELECT id FROM orders WHERE status = 'abandoned' AND recovery_notified_at IS NULL
      AND recovery_next_at <= now() ORDER BY abandoned_at LIMIT 10 FOR UPDATE SKIP LOCKED)
    RETURNING id, customer_name, customer_email, customer_phone, shipping_address, subtotal_cents, shipping_cents,
      total_cents, currency, created_at, abandoned_at, recovery_attempts, stripe_payment_intent_id`;
  let notified = 0;
  for (const order of rows as OrderRow[]) {
    const items = await sql`SELECT name, sku, quantity, unit_price_cents FROM order_items WHERE order_id = ${order.id}::uuid ORDER BY id`;
    const addr = order.shipping_address ?? {};
    const text = (k: string) => (typeof addr[k] === "string" && String(addr[k]).trim() ? String(addr[k]).trim() : null);
    let paymentFailed = false;
    if (order.stripe_payment_intent_id) {
      try {
        const intent = await getStripe().paymentIntents.retrieve(order.stripe_payment_intent_id);
        paymentFailed = Boolean(intent.last_payment_error);
      } catch { /* unknown → treat as not attempted */ }
    }
    const checkout: AbandonedCheckout = {
      id: order.id,
      customerName: order.customer_name,
      customerEmail: order.customer_email,
      customerPhone: order.customer_phone ?? text("phone"),
      company: text("company"),
      country: text("country"),
      subtotalCents: Number(order.subtotal_cents),
      shippingCents: Number(order.shipping_cents ?? 0),
      totalCents: Number(order.total_cents),
      currency: order.currency ?? "USD",
      createdAt: order.created_at,
      abandonedAt: order.abandoned_at,
      paymentFailed,
      items: (items as Array<{ name: string; sku: string | null; quantity: number; unit_price_cents: number }>).map((i) => ({
        name: i.name, sku: i.sku, quantity: Number(i.quantity), unitPriceCents: Number(i.unit_price_cents),
      })),
    };
    const link = recoveryUrl(order.id, siteUrl);
    const event = abandonedCheckoutEvent(checkout, link, siteUrl);

    if (order.recovery_attempts === 1) {
      await sendSalesNotification({
        subject: `Abandoned checkout ${checkoutRef(order.id)} — ${checkout.customerName} — ${event.total.toLocaleString("en-US", { style: "currency", currency: "USD" })}`,
        replyTo: checkout.customerEmail,
        idempotencyKey: `abandoned-checkout:${order.id}`,
        text:
          `A customer started checkout but did not pay${paymentFailed ? " (their card payment failed)" : ""}.\n\n` +
          `Customer: ${checkout.customerName}\nEmail: ${checkout.customerEmail}\nPhone: ${checkout.customerPhone ?? "—"}\n` +
          `Company: ${checkout.company ?? "—"}\nCountry: ${checkout.country ?? "—"}\n\n` +
          `${checkout.items.map((i) => `${i.quantity} × ${i.name}${i.sku ? ` [${i.sku}]` : ""}`).join("\n")}\n\n` +
          `Total: ${event.total.toLocaleString("en-US", { style: "currency", currency: "USD" })}\n` +
          `Recovery link (takes them straight to payment): ${link ?? "not configured"}\n\n` +
          `${url ? "The CRM webhook has been sent the follow-up email draft." : "Suggested follow-up email:"}\n\n` +
          `Subject: ${event.followup_subject}\n\n${event.followup_body}`,
      }).catch(() => console.error("[email] Abandoned checkout notification is pending"));
    }

    if (!url) {
      await sql`UPDATE orders SET recovery_notified_at = now(), recovery_error = NULL WHERE id = ${order.id}::uuid`;
      notified++;
      continue;
    }
    try {
      await postToCrmWebhook(url, secret, event.event, `checkout:${order.id}`, event);
      await sql`UPDATE orders SET recovery_notified_at = now(), recovery_error = NULL WHERE id = ${order.id}::uuid`;
      notified++;
    } catch (error) {
      const label = webhookErrorLabel(error);
      await sql`UPDATE orders SET recovery_error = ${label},
          recovery_next_at = now() + ${Math.min(3600, 120 * 2 ** Math.min(order.recovery_attempts, 5))} * interval '1 second'
        WHERE id = ${order.id}::uuid`;
      console.error(`[webhook] Abandoned checkout: ${label}`);
    }
  }
  return notified;
}
