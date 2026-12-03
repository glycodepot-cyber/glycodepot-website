"use client";

import { useEffect, useRef } from "react";
import { clearCart } from "@/lib/cart/store";
import { trackPurchase } from "@/lib/analytics/dataLayer";
import type { PurchaseMeasurement } from "@/lib/payments/verifiedPurchase";
import type { ConfirmedOrder } from "@/lib/payments/confirmed-order";
import { appendOrder } from "@/lib/orders/store";

export function CheckoutSuccessClient({ purchase, order }: { purchase: PurchaseMeasurement | null; order: ConfirmedOrder | null }) {
  const tracked = useRef(false);
  useEffect(() => {
    if (!purchase || tracked.current) return;
    tracked.current = true;
    // The order joins the customer's local history only once it is paid.
    if (order) {
      appendOrder({
        orderId: order.orderNumber,
        internalOrderId: order.orderId,
        placedAt: order.placedAt,
        customerEmail: order.customerEmail,
        customerName: order.customerName,
        subtotal: order.total,
        lines: order.lines,
      });
    }
    clearCart();
    trackPurchase(purchase);
  }, [purchase, order]);
  return null;
}
