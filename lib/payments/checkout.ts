import { isQuotePriceCents } from "@/lib/cart/price-policy";
import "server-only";

import { getDb, isDatabaseConfigured } from "@/lib/db";
import { getStripe, isStripeConfigured } from "./stripe";
import { hasDryIceTag, shippingFeeCents } from "./shipping";
import { createHash } from "node:crypto";
import { checkoutRef } from "./checkout-ref";

type Address = { firstName:string; lastName:string; company?:string; address1:string; city:string; state:string; postal:string; country:string };

type Customer = {
  name: string;
  email: string;
  phone: string;
  company?: string;
  address1: string;
  postal_code?: string;
  country?: string;
  shippingAddress?: Address;
  billingAddress?: Address;
};

type CheckoutItem = { productId: string; variantId?: string; quantity: number };

type PriceRow = {
  product_id: string;
  variant_id: string | null;
  name: string;
  sku: string | null;
  unit_price_cents: number | null;
  stock_quantity: number;
  is_rfq: boolean;
  tags: string[];
};

let schemaReady: Promise<void> | null = null;
/**
 * Order numbers (#10001, #10002, ...) are assigned only when an order is paid
 * (see lib/payments/paid.ts). Before that the row is a checkout, identified by
 * its checkout reference (GD-CO-XXXXXXXX), and is followed up as an abandoned
 * checkout if it is never paid.
 */
export function ensureOrderSchema() {
  if (schemaReady) return schemaReady;
  const sql=getDb();
  schemaReady=(async()=>{
    await sql`CREATE SEQUENCE IF NOT EXISTS glycodepot_order_number_seq START WITH 10001`;
    await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_number bigint`;
    await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS billing_address jsonb NOT NULL DEFAULT '{}'`;
    await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS requires_dry_ice boolean NOT NULL DEFAULT false`;
    await sql`ALTER TABLE orders ALTER COLUMN order_number DROP DEFAULT`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS orders_order_number_idx ON orders(order_number)`;
    const [state] = await sql`SELECT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'recovery_attempts') AS present`;
    if (!state?.present) {
      await sql`ALTER TABLE orders
        ADD COLUMN IF NOT EXISTS checkout_fingerprint text,
        ADD COLUMN IF NOT EXISTS customer_phone text,
        ADD COLUMN IF NOT EXISTS abandoned_at timestamptz,
        ADD COLUMN IF NOT EXISTS recovered_at timestamptz,
        ADD COLUMN IF NOT EXISTS recovery_notified_at timestamptz,
        ADD COLUMN IF NOT EXISTS recovery_clicked_at timestamptz,
        ADD COLUMN IF NOT EXISTS recovery_attempts integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS recovery_next_at timestamptz,
        ADD COLUMN IF NOT EXISTS recovery_error text`;
      await sql`CREATE INDEX IF NOT EXISTS orders_status_created_idx ON orders(status, created_at)`;
      await sql`CREATE INDEX IF NOT EXISTS orders_checkout_fingerprint_idx ON orders(checkout_fingerprint)`;
    }
  })().catch((error) => { schemaReady = null; throw error; });
  return schemaReady;
}

/** Same customer, cart, addresses and total → same checkout (no duplicate orders on "Back"). */
function checkoutFingerprint(parts: unknown): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

const REUSABLE_INTENT = new Set(["requires_payment_method", "requires_confirmation", "requires_action"]);

export function isInternalCheckoutEnabled(): boolean {
  return process.env.CHECKOUT_PROVIDER === "stripe";
}

export async function prepareInternalPayment(
  customer: Customer,
  items: CheckoutItem[],
  idempotencyKey: string,
): Promise<{ orderId: string; checkoutRef: string; clientSecret: string; subtotal: number; shipping: number; total: number; requiresDryIce: boolean }> {
  if (!isDatabaseConfigured() || !isStripeConfigured()) {
    throw new Error("Internal checkout is not fully configured.");
  }
  if (!items.length) throw new Error("Your cart is empty.");

  const sql = getDb();
  await ensureOrderSchema();
  const priced: Array<PriceRow & { quantity: number }> = [];

  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
      throw new Error("Invalid item quantity.");
    }

    const rows = item.variantId
      ? await sql`SELECT p.id AS product_id, v.id AS variant_id,
                         concat(p.name, CASE WHEN v.name IS NULL THEN '' ELSE ' — ' || v.name END) AS name,
                         coalesce(v.sku, p.sku) AS sku,
                         v.price_cents AS unit_price_cents,
                         v.stock_quantity, p.is_rfq, p.tags
                  FROM products p
                  JOIN product_variants v ON v.product_id = p.id
                  WHERE p.id = ${item.productId} AND v.id = ${item.variantId}
                    AND p.is_active = true AND v.is_active = true`
      : await sql`SELECT p.id AS product_id, NULL::text AS variant_id,
                         p.name, p.sku, p.price_cents AS unit_price_cents,
                         p.stock_quantity, p.is_rfq, p.tags
                  FROM products p
                  WHERE p.id = ${item.productId} AND p.is_active = true`;
    const row = (rows as unknown as PriceRow[])[0];
    if (!row) throw new Error("A product in your cart is no longer available.");
    if (isQuotePriceCents(row.unit_price_cents)) {
      throw new Error(`${row.name} requires a quotation and cannot be checked out.`);
    }
    if (row.stock_quantity < item.quantity) {
      throw new Error(`${row.name} does not have enough stock.`);
    }
    priced.push({ ...row, quantity: item.quantity });
  }

  const subtotalCents = priced.reduce(
    (sum, item) => sum + item.unit_price_cents! * item.quantity,
    0,
  );
  const requiresDryIce = priced.some((item) => hasDryIceTag(item.tags));
  const country = customer.shippingAddress?.country ?? customer.country ?? "US";
  const shippingCents = shippingFeeCents(country, requiresDryIce);
  const totalCents = subtotalCents + shippingCents;
  const shippingAddress = customer.shippingAddress ?? { line1:customer.address1, postal:customer.postal_code??"", country };
  const billingAddress = customer.billingAddress ?? shippingAddress;
  const email = customer.email.trim().toLowerCase();
  const fingerprint = checkoutFingerprint({
    email,
    items: priced.map((i) => [i.product_id, i.variant_id, i.quantity, i.unit_price_cents]).sort(),
    shippingAddress,
    billingAddress,
    totalCents,
  });
  const summary = {
    subtotal: subtotalCents / 100,
    shipping: shippingCents / 100,
    total: totalCents / 100,
    requiresDryIce,
  };

  // Reuse the open checkout when the customer goes back and continues again.
  const open = await sql`SELECT id, stripe_payment_intent_id FROM orders
    WHERE checkout_fingerprint = ${fingerprint} AND status IN ('pending_payment', 'payment_failed', 'abandoned')
      AND stripe_payment_intent_id IS NOT NULL AND created_at > now() - interval '24 hours'
    ORDER BY created_at DESC LIMIT 1`;
  if (open[0]) {
    try {
      const intent = await getStripe().paymentIntents.retrieve(String(open[0].stripe_payment_intent_id));
      if (REUSABLE_INTENT.has(intent.status) && intent.amount === totalCents && intent.client_secret) {
        const orderId = String(open[0].id);
        await sql`UPDATE orders SET status = 'pending_payment', abandoned_at = NULL, updated_at = now()
          WHERE id = ${orderId}::uuid AND recovery_notified_at IS NULL`;
        return { orderId, checkoutRef: checkoutRef(orderId), clientSecret: intent.client_secret, ...summary };
      }
    } catch {
      // Fall through and start a fresh checkout.
    }
  }

  const orders = await sql`INSERT INTO orders
    (customer_email, customer_name, customer_phone, status, subtotal_cents, shipping_cents, total_cents, currency,
     shipping_address, billing_address, requires_dry_ice, checkout_fingerprint)
    VALUES (${email}, ${customer.name.trim()}, ${customer.phone?.trim() || null}, 'pending_payment',
      ${subtotalCents}, ${shippingCents}, ${totalCents}, 'USD', ${JSON.stringify({...shippingAddress,phone:customer.phone})}::jsonb,
      ${JSON.stringify(billingAddress)}::jsonb, ${requiresDryIce}, ${fingerprint})
    RETURNING id`;
  const orderId = String((orders as unknown as Array<{ id:string }>)[0].id);
  const ref = checkoutRef(orderId);

  for (const item of priced) {
    await sql`INSERT INTO order_items
      (order_id, product_id, variant_id, sku, name, quantity, unit_price_cents, line_total_cents)
      VALUES (${orderId}::uuid, ${item.product_id}, ${item.variant_id}, ${item.sku}, ${item.name},
        ${item.quantity}, ${item.unit_price_cents!}, ${item.unit_price_cents! * item.quantity})`;
  }

  try {
    const intent = await getStripe().paymentIntents.create(
      {
        amount: totalCents,
        currency: "usd",
        automatic_payment_methods: { enabled: true },
        receipt_email: email,
        description: `GlycoDepot checkout ${ref}`,
        metadata: { orderId, checkoutRef: ref },
      },
      { idempotencyKey: `${idempotencyKey}:${orderId}` },
    );
    if (!intent.client_secret) throw new Error("Stripe did not return a payment secret.");
    await sql`UPDATE orders SET stripe_payment_intent_id = ${intent.id}, updated_at = now()
              WHERE id = ${orderId}::uuid`;
    return { orderId, checkoutRef: ref, clientSecret: intent.client_secret, ...summary };
  } catch (error) {
    await sql`UPDATE orders SET status = 'checkout_failed', updated_at = now()
              WHERE id = ${orderId}::uuid`;
    throw error;
  }
}

export async function createInternalCheckout(
  customer: Customer,
  items: CheckoutItem[],
  idempotencyKey: string,
): Promise<{ orderId: string; paymentLink: string; subtotal: number; total: number }> {
  if (!isDatabaseConfigured() || !isStripeConfigured()) {
    throw new Error("Internal checkout is not fully configured.");
  }
  if (!items.length) throw new Error("Your cart is empty.");

  const sql = getDb();
  const priced: Array<PriceRow & { quantity: number }> = [];

  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
      throw new Error("Invalid item quantity.");
    }

    const rows = item.variantId
      ? await sql`SELECT p.id AS product_id, v.id AS variant_id,
                         concat(p.name, CASE WHEN v.name IS NULL THEN '' ELSE ' — ' || v.name END) AS name,
                         coalesce(v.sku, p.sku) AS sku,
                         v.price_cents AS unit_price_cents,
                         v.stock_quantity, p.is_rfq
                  FROM products p
                  JOIN product_variants v ON v.product_id = p.id
                  WHERE p.id = ${item.productId} AND v.id = ${item.variantId}
                    AND p.is_active = true AND v.is_active = true`
      : await sql`SELECT p.id AS product_id, NULL::text AS variant_id,
                         p.name, p.sku, p.price_cents AS unit_price_cents,
                         p.stock_quantity, p.is_rfq
                  FROM products p
                  WHERE p.id = ${item.productId} AND p.is_active = true`;
    const row = (rows as unknown as PriceRow[])[0];
    if (!row) throw new Error("A product in your cart is no longer available.");
    // Checkout eligibility is determined by the selected item's price. Imported
    // products can retain a stale product-level RFQ flag after variants are priced.
    if (isQuotePriceCents(row.unit_price_cents)) {
      throw new Error(`${row.name} requires a quotation and cannot be checked out.`);
    }
    if (row.stock_quantity < item.quantity) {
      throw new Error(`${row.name} does not have enough stock.`);
    }
    priced.push({ ...row, quantity: item.quantity });
  }

  const subtotalCents = priced.reduce(
    (sum, item) => sum + item.unit_price_cents! * item.quantity,
    0,
  );
  const orders = await sql`INSERT INTO orders
    (customer_email, customer_name, status, subtotal_cents, total_cents, currency, shipping_address)
    VALUES (${customer.email.trim().toLowerCase()}, ${customer.name.trim()}, 'pending_payment',
      ${subtotalCents}, ${subtotalCents}, 'USD', ${JSON.stringify({
        line1: customer.address1,
        postalCode: customer.postal_code ?? "",
        country: customer.country ?? "US",
        phone: customer.phone,
      })}::jsonb)
    RETURNING id`;
  const orderId = String((orders as unknown as Array<{ id: string }>)[0].id);

  for (const item of priced) {
    await sql`INSERT INTO order_items
      (order_id, product_id, variant_id, sku, name, quantity, unit_price_cents, line_total_cents)
      VALUES (${orderId}::uuid, ${item.product_id}, ${item.variant_id}, ${item.sku}, ${item.name},
        ${item.quantity}, ${item.unit_price_cents!}, ${item.unit_price_cents! * item.quantity})`;
  }

  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  try {
    const session = await getStripe().checkout.sessions.create(
      {
        mode: "payment",
        customer_email: customer.email.trim().toLowerCase(),
        client_reference_id: orderId,
        metadata: { orderId },
        line_items: priced.map((item) => ({
          quantity: item.quantity,
          price_data: {
            currency: "usd",
            unit_amount: item.unit_price_cents!,
            product_data: { name: item.name, metadata: { productId: item.product_id } },
          },
        })),
        success_url: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/checkout`,
        billing_address_collection: "required",
        phone_number_collection: { enabled: true },
      },
      { idempotencyKey },
    );
    if (!session.url) throw new Error("Stripe did not return a checkout URL.");
    await sql`UPDATE orders SET stripe_checkout_session_id = ${session.id}, updated_at = now()
              WHERE id = ${orderId}::uuid`;
    return {
      orderId,
      paymentLink: session.url,
      subtotal: subtotalCents / 100,
      total: subtotalCents / 100,
    };
  } catch (error) {
    await sql`UPDATE orders SET status = 'checkout_failed', updated_at = now()
              WHERE id = ${orderId}::uuid`;
    throw error;
  }
}
