import { syncAuthorized } from "@/lib/crm/auth";
import { drainWebsiteSales } from "@/lib/crm/sales";
import { runAbandonedCheckouts } from "@/lib/payments/abandoned";

export const maxDuration = 300;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) return Response.json({ error: "Sync is not configured" }, { status: 503 });
  if (!syncAuthorized(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Abandoned checkouts run first and on their own, so a CRM outage never delays them.
  let abandoned: Awaited<ReturnType<typeof runAbandonedCheckouts>> | { error: string };
  try { abandoned = await runAbandonedCheckouts(); }
  catch { abandoned = { error: "Abandoned checkout follow-up is pending" }; console.error("[checkout] Abandoned checkout sweep failed"); }
  try {
    return Response.json({ ...(await drainWebsiteSales()), abandoned }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("[ghl] Sales sync unavailable");
    return Response.json({ error: "Sales sync unavailable" }, { status: 503 });
  }
}

export const GET = POST;
