import type { Metadata } from "next";
import Link from "next/link";
import { Container, Section } from "@/components/primitives";
import { PageHero } from "@/components/site/PageHero";
import { ResumePayment } from "@/components/site/cart/ResumePayment";
import { getDb, isDatabaseConfigured } from "@/lib/db";
import { isOrderId } from "@/lib/admin/order-format";
import { checkoutRef } from "@/lib/payments/checkout-ref";
import { verifyRecoveryToken } from "@/lib/payments/recovery";
import { getStripe, isStripeConfigured } from "@/lib/payments/stripe";
import { formatUSD } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Complete your order",
  robots: { index: false, follow: false },
};

const PAYABLE = new Set(["requires_payment_method", "requires_confirmation", "requires_action"]);

type Addr = Record<string, unknown>;
const str = (a: Addr, k: string) => (typeof a[k] === "string" ? String(a[k]) : "");

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl rounded-[var(--radius-xl)] border bg-white p-10 text-center">
      <h2 className="type-h3">{title}</h2>
      <div className="mt-3 text-[var(--color-muted-foreground)]">{children}</div>
    </div>
  );
}

export default async function ResumeCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { id } = await params;
  const { t } = await searchParams;
  const hero = <PageHero title="Complete your order" breadcrumbs={[{ label: "Checkout" }]} />;
  const wrap = (body: React.ReactNode) => (
    <>
      {hero}
      <Section spacing="default"><Container>{body}</Container></Section>
    </>
  );
  const help = (
    <>Contact <a className="underline" href="mailto:info@glycodepot.com">info@glycodepot.com</a> and we&apos;ll help you complete it.</>
  );

  if (!isOrderId(id) || !verifyRecoveryToken(id, t) || !isDatabaseConfigured() || !isStripeConfigured()) {
    return wrap(<Message title="This payment link is not valid">It may have expired. {help}</Message>);
  }

  const sql = getDb();
  const [orders, items] = await Promise.all([
    sql`SELECT customer_name, customer_email, status, order_number, total_cents, shipping_cents,
        billing_address, shipping_address, stripe_payment_intent_id FROM orders WHERE id = ${id}::uuid`,
    sql`SELECT name, quantity, line_total_cents FROM order_items WHERE order_id = ${id}::uuid ORDER BY id`,
  ]);
  const order = orders[0];
  if (!order) return wrap(<Message title="We couldn't find this checkout">{help}</Message>);
  if (order.status === "paid") {
    return wrap(
      <Message title="This order is already paid">
        Thank you — order #{String(order.order_number ?? "")} is confirmed. <Link className="underline" href="/products">Continue browsing</Link>
      </Message>,
    );
  }

  let intent;
  try {
    intent = await getStripe().paymentIntents.retrieve(String(order.stripe_payment_intent_id));
  } catch {
    intent = null;
  }
  if (intent?.status === "succeeded" || intent?.status === "processing") {
    return wrap(<Message title="This order is already paid">Thank you — we&apos;ve received your payment. <Link className="underline" href="/products">Continue browsing</Link></Message>);
  }
  if (!intent || !intent.client_secret || !PAYABLE.has(intent.status)) {
    return wrap(<Message title="This checkout can no longer be paid online">{help}</Message>);
  }

  await sql`UPDATE orders SET recovery_clicked_at = coalesce(recovery_clicked_at, now()) WHERE id = ${id}::uuid`;

  const billingRaw = ((order.billing_address && Object.keys(order.billing_address).length ? order.billing_address : order.shipping_address) ?? {}) as Addr;
  const billing = {
    firstName: str(billingRaw, "firstName"),
    lastName: str(billingRaw, "lastName"),
    company: str(billingRaw, "company"),
    address1: str(billingRaw, "address1") || str(billingRaw, "line1"),
    city: str(billingRaw, "city"),
    state: str(billingRaw, "state"),
    postal: str(billingRaw, "postal"),
    country: str(billingRaw, "country") || "US",
  };

  return wrap(
    <div className="space-y-8">
      <div className="mx-auto max-w-3xl rounded-[var(--radius-xl)] border bg-white p-6">
        <p className="text-sm text-[var(--color-muted-foreground)]">Hi {String(order.customer_name).split(" ")[0]}, your order is ready for payment:</p>
        <ul className="mt-3 divide-y text-sm">
          {items.map((i, n) => (
            <li key={n} className="flex justify-between gap-4 py-2">
              <span>{Number(i.quantity)} × {String(i.name)}</span>
              <span className="whitespace-nowrap">{formatUSD(Number(i.line_total_cents) / 100)}</span>
            </li>
          ))}
          {Number(order.shipping_cents) ? (
            <li className="flex justify-between py-2"><span>Shipping</span><span>{formatUSD(Number(order.shipping_cents) / 100)}</span></li>
          ) : null}
        </ul>
      </div>
      <ResumePayment
        clientSecret={intent.client_secret}
        amount={intent.amount / 100}
        billing={billing}
        email={String(order.customer_email)}
        orderId={id}
        checkoutRef={checkoutRef(id)}
      />
    </div>,
  );
}
