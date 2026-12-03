"use client";

import { Elements } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { PaymentStep, type Address } from "./CheckoutView";

const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
const stripePromise = key ? loadStripe(key) : null;

/** Payment form for a saved checkout, opened from the follow-up email link. */
export function ResumePayment(props: {
  clientSecret: string;
  amount: number;
  billing: Address;
  email: string;
  orderId: string;
  checkoutRef: string;
}) {
  return (
    <Elements stripe={stripePromise} options={{ clientSecret: props.clientSecret, appearance: { theme: "stripe" } }}>
      <PaymentStep
        amount={props.amount}
        billing={props.billing}
        email={props.email}
        orderId={props.orderId}
        checkoutRef={props.checkoutRef}
      />
    </Elements>
  );
}
