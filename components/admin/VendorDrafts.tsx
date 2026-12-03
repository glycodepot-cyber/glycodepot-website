import type { VendorDraft } from "@/lib/vendors/drafts";

function mailto(d: VendorDraft): string {
  const params = new URLSearchParams();
  if (d.cc.length) params.set("cc", d.cc.join(","));
  params.set("subject", d.subject);
  params.set("body", d.body);
  return `mailto:${encodeURIComponent(d.to ?? "")}?${params.toString().replace(/\+/g, "%20")}`;
}

/** Vendor draft emails attached to a quote request or paid order, plus CRM webhook status. */
export function VendorDrafts({
  drafts,
  webhook,
}: {
  drafts: VendorDraft[] | undefined;
  webhook?: { enabled: boolean; delivered: boolean; error: string | null } | null;
}) {
  return (
    <section className="rounded-xl border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Vendor emails</h2>
        {webhook?.enabled ? (
          <span className={`rounded px-2 py-0.5 text-xs ${webhook.delivered ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900"}`}>
            CRM webhook: {webhook.delivered ? "sent" : webhook.error ? `retrying (${webhook.error})` : "pending"}
          </span>
        ) : (
          <span className="rounded bg-gray-100 px-2 py-0.5 text-xs">CRM webhook not configured</span>
        )}
      </div>
      {!drafts?.length ? (
        <p className="mt-3 text-sm text-gray-600">No vendor-owned products in this request.</p>
      ) : (
        <div className="mt-4 space-y-5">
          {drafts.map((d) => (
            <article key={d.vendorId} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="text-sm">
                  <p className="font-semibold">{d.vendorCompany}</p>
                  <p className="text-gray-600">
                    To: {d.to ?? <span className="font-semibold text-amber-700">no purchasing email on the vendor</span>}
                    {d.cc.length ? ` · CC: ${d.cc.join(", ")}` : ""}
                  </p>
                  <p className="mt-1"><span className="text-gray-600">Subject:</span> {d.subject}</p>
                </div>
                {d.to ? (
                  <a href={mailto(d)} className="rounded-lg border border-green-800 px-3 py-1.5 text-sm font-semibold text-green-800">
                    Open in email
                  </a>
                ) : null}
              </div>
              <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded bg-gray-50 p-3 text-sm leading-6">{d.body}</pre>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
