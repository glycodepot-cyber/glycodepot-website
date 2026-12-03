import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

const DAYS = 30;

function secret(): string | null {
  return process.env.CHECKOUT_RECOVERY_SECRET?.trim() || process.env.STRIPE_WEBHOOK_SECRET?.trim() || null;
}

function sign(orderId: string, expires: number, key: string): string {
  return createHmac("sha256", key).update(`checkout-recovery:${orderId}:${expires}`).digest("base64url");
}

/** Link that takes the customer straight back to the payment form for this checkout. */
export function recoveryUrl(orderId: string, siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.glycodepot.com"): string | null {
  const key = secret();
  if (!key) return null;
  const expires = Math.floor(Date.now() / 1000) + DAYS * 86_400;
  return `${siteUrl.replace(/\/$/, "")}/checkout/resume/${orderId}?t=${expires}.${sign(orderId, expires, key)}`;
}

export function verifyRecoveryToken(orderId: string, token: string | undefined): boolean {
  const key = secret();
  if (!key || !token) return false;
  const [exp, mac] = token.split(".");
  const expires = Number(exp);
  if (!Number.isSafeInteger(expires) || expires < Date.now() / 1000 || !mac) return false;
  const expected = Buffer.from(sign(orderId, expires, key));
  const given = Buffer.from(mac);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
