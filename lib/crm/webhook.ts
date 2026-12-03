import "server-only";

import { createHmac, randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import type { SalesPayload } from "./client";
import { crmWebhookEvent } from "./webhook-event";

/**
 * Outbound CRM webhook. Every quote request and order stored in
 * website_sales_requests is POSTed as JSON to CRM_WEBHOOK_URL, including any
 * vendor draft emails, so the CRM automation can send them.
 *
 * - Delivery is tracked per payload version: an order is posted when created
 *   and again when it is paid (event "order.paid", with vendor drafts).
 * - Failed posts retry with backoff from the drain (right after capture and
 *   from the hourly cron).
 * - When CRM_WEBHOOK_SECRET is set, the body is signed:
 *   X-GlycoDepot-Signature: sha256=<hex HMAC-SHA256(secret, `${timestamp}.${body}`)>
 *   X-GlycoDepot-Timestamp: <unix seconds>
 */
export function crmWebhookEnabled(): boolean {
  return Boolean(process.env.CRM_WEBHOOK_URL?.trim());
}

/**
 * Adds the webhook tracking columns. The first time they are added, every
 * existing row is marked delivered so switching the webhook on never replays
 * historical quotes and orders into the CRM. Called from ensureSalesSchema,
 * before any new request can be captured.
 */
export async function ensureWebhookColumns(): Promise<void> {
  const sql = getDb();
  const [state] = await sql`SELECT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'website_sales_requests'
      AND column_name = 'webhook_delivered_version') AS present`;
  if (state?.present) return;
  await sql`ALTER TABLE website_sales_requests
    ADD COLUMN IF NOT EXISTS webhook_delivered_version integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS webhook_attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS webhook_next_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS webhook_locked_until timestamptz,
    ADD COLUMN IF NOT EXISTS webhook_lease uuid,
    ADD COLUMN IF NOT EXISTS webhook_error text,
    ADD COLUMN IF NOT EXISTS webhook_delivered_at timestamptz`;
  await sql`UPDATE website_sales_requests SET webhook_delivered_version = version
    WHERE webhook_delivered_version = 0`;
}

/** POSTs one signed event. Throws "CRM webhook HTTP <status>" or a network error. */
export async function postToCrmWebhook(
  url: string,
  secret: string | undefined,
  eventName: string,
  deliveryId: string,
  event: unknown,
): Promise<void> {
  const body = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "GlycoDepot-Webhook/1",
    "X-GlycoDepot-Event": eventName,
    "X-GlycoDepot-Delivery": deliveryId,
    "X-GlycoDepot-Timestamp": timestamp,
  };
  if (secret) {
    headers["X-GlycoDepot-Signature"] = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
  }
  const response = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`CRM webhook HTTP ${response.status}`);
}

export function webhookErrorLabel(error: unknown): string {
  // Status code only: provider response bodies may echo customer data.
  return error instanceof Error && /^CRM webhook HTTP \d+$/.test(error.message) ? error.message : "CRM webhook unreachable";
}

export async function drainCrmWebhook(limit = 5) {
  const url = process.env.CRM_WEBHOOK_URL?.trim();
  if (!url) return { delivered: 0, failed: 0 };
  const secret = process.env.CRM_WEBHOOK_SECRET?.trim();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.glycodepot.com";
  const sql = getDb();
  const lease = randomUUID();
  const rows = await sql`UPDATE website_sales_requests SET
      webhook_lease = ${lease}::uuid, webhook_locked_until = now() + interval '2 minutes',
      webhook_attempts = webhook_attempts + 1
    WHERE id IN (SELECT id FROM website_sales_requests
      WHERE webhook_delivered_version < version AND webhook_next_at <= now()
        AND (webhook_locked_until IS NULL OR webhook_locked_until < now())
      ORDER BY created_at LIMIT ${Math.min(10, Math.max(1, limit))} FOR UPDATE SKIP LOCKED)
    RETURNING id, payload, version, created_at, webhook_attempts`;
  let delivered = 0;
  let failed = 0;
  type Row = { id: string; payload: SalesPayload; version: number; created_at: string; webhook_attempts: number };
  for (const row of rows as Row[]) {
    const event = crmWebhookEvent(row, row.payload, siteUrl);
    try {
      await postToCrmWebhook(url, secret, event.event, `${row.id}:${row.version}`, event);
      await sql`UPDATE website_sales_requests SET webhook_delivered_version = ${row.version},
          webhook_lease = NULL, webhook_locked_until = NULL, webhook_error = NULL, webhook_delivered_at = now()
        WHERE id = ${row.id}::uuid AND webhook_lease = ${lease}::uuid`;
      delivered++;
    } catch (error) {
      const label = webhookErrorLabel(error);
      await sql`UPDATE website_sales_requests SET webhook_lease = NULL, webhook_locked_until = NULL,
          webhook_error = ${label},
          webhook_next_at = now() + ${Math.min(3600, 60 * 2 ** Math.min(row.webhook_attempts, 6))} * interval '1 second'
        WHERE id = ${row.id}::uuid AND webhook_lease = ${lease}::uuid`;
      console.error(`[webhook] ${label}`);
      failed++;
    }
  }
  return { delivered, failed };
}
