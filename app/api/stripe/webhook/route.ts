import { NextResponse } from "next/server";
import Stripe from "stripe";
import { getDb, isDatabaseConfigured } from "@/lib/db";
import { getStripe, isStripeConfigured } from "@/lib/payments/stripe";
import { sendSalesNotification } from "@/lib/email/notifications";
import { captureWebsiteOrder, salesSyncEnabled, drainWebsiteSales } from "@/lib/crm/sales";
import { after } from "next/server";
import { markOrderPaid } from "@/lib/payments/paid";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !isStripeConfigured() || !isDatabaseConfigured()) {
    return NextResponse.json({ error: "Stripe webhook is not configured" }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(await request.text(), signature, secret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") {
    const session = event.data.object;
    const orderId = session.metadata?.orderId ?? session.client_reference_id;
    if (orderId) {
      // Checkout completion is not payment confirmation for delayed methods.
      const paid = event.type === "checkout.session.completed" && session.payment_status === "paid";
      const status = event.type === "checkout.session.expired" ? "expired" : paid ? "paid" : "pending_payment";
      const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : null;
      const sql = getDb();
      if (paid) {
        await markOrderPaid(orderId, paymentIntent);
        if (salesSyncEnabled()) await captureWebsiteOrder(orderId, true);
      } else {
        await sql`UPDATE orders SET status = ${status}, stripe_payment_intent_id = ${paymentIntent},
                  updated_at = now() WHERE id = ${orderId}::uuid AND status != 'paid'`;
      }
    }
  }

  if (event.type === "payment_intent.succeeded" || event.type === "payment_intent.payment_failed") {
    const intent = event.data.object;
    const orderId = intent.metadata?.orderId;
    if (orderId) {
      const status = event.type === "payment_intent.succeeded" ? "paid" : "payment_failed";
      const sql = getDb();
      if (status === "paid") {
        await markOrderPaid(orderId, intent.id);
        if (salesSyncEnabled()) await captureWebsiteOrder(orderId, true);
      } else {
        // A declined card keeps the checkout open; it is followed up if never paid.
        await sql`UPDATE orders SET status = 'payment_failed', stripe_payment_intent_id = ${intent.id},
                  updated_at = now() WHERE id = ${orderId}::uuid AND status IN ('pending_payment', 'payment_failed')`;
      }
      if (event.type === "payment_intent.succeeded" && !salesSyncEnabled()) {
        const orders = await sql`SELECT customer_name, customer_email, order_number FROM orders WHERE id = ${orderId}::uuid`;
        const order = (orders as unknown as Array<{ customer_name: string; customer_email: string; order_number: string | null }>)[0];
        const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
          .format(intent.amount_received / 100);
        await sendSalesNotification({
          subject: `Paid GlycoDepot order #${order?.order_number ?? orderId}`,
          replyTo: order?.customer_email,
          text:
            `A customer completed payment.\n\n` +
            `Order: ${orderId}\n` +
            `Customer: ${order?.customer_name ?? "—"}\n` +
            `Email: ${order?.customer_email ?? intent.receipt_email ?? "—"}\n` +
            `Amount paid: ${amount}\n` +
            `Stripe payment intent: ${intent.id}`,
        });
      }
    }
  }

  if (salesSyncEnabled()) after(async () => {
    try { await drainWebsiteSales(); }
    catch { console.error("[ghl] Paid order is saved; CRM delivery is pending"); }
  });
  return NextResponse.json({ received: true });
}
