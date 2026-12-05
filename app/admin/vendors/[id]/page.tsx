import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getVendor, listVendorProducts } from "@/lib/vendors/store";
import { VendorFields } from "@/components/admin/VendorFields";
import { assignBySkuAction, releaseProductAction, updateVendorAction } from "../actions";

export const dynamic = "force-dynamic";

/** The host, for link text; the stored value may be a deep link or a catalogue search. */
function websiteHost(value: string): string | null {
  try {
    return new URL(value).host.replace(/^www\./, "");
  } catch {
    return null;
  }
}

type Search = {
  created?: string;
  saved?: string;
  error?: string;
  assigned?: string;
  requested?: string;
  released?: string;
};

export default async function AdminVendorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  await requireAdmin();
  const { id } = await params;
  const q = await searchParams;
  const vendor = await getVendor(id);
  if (!vendor) notFound();
  const products = await listVendorProducts(id);
  const box = "rounded-xl border bg-white p-6";
  const notice =
    q.created ? "Vendor created." :
    q.saved ? "Vendor saved." :
    q.assigned ? `Assigned ${q.assigned} of ${q.requested} SKUs to ${vendor.name}.` :
    q.released ? "Listing moved back to GlycoDepot (admin)." : null;

  return (
    <div>
      <Link href="/admin/vendors" className="text-sm font-semibold text-[var(--color-brand)]">← Vendors</Link>
      <h1 className="mt-3 text-3xl font-bold">{vendor.name}</h1>
      {notice ? <p className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-green-800">{notice}</p> : null}
      {q.error ? <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-red-800">{q.error}</p> : null}
      {!vendor.contact_email ? (
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-amber-900">
          Add a purchasing email below. Until then, vendor drafts are still created but have no recipient.
        </p>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section className={box}>
            <h2 className="text-lg font-bold">Vendor details</h2>
            <form action={updateVendorAction} className="mt-4 grid gap-5">
              <input type="hidden" name="id" value={vendor.id} />
              <VendorFields vendor={vendor} />
              <div><button className="rounded-lg bg-[var(--color-brand)] px-5 py-2.5 font-semibold text-white">Save vendor</button></div>
            </form>
          </section>

          <section className={box}>
            <h2 className="text-lg font-bold">Listings ({products.length})</h2>
            <form action={assignBySkuAction} className="mt-4 flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={vendor.id} />
              <label className="grow text-sm font-semibold">
                Assign existing products by GlycoDepot SKU
                <input name="skus" placeholder="GDA-30-SUP-001, GDA-30-SUP-002" className="mt-1 h-11 w-full rounded-lg border px-3 font-normal" />
              </label>
              <button className="h-11 rounded-lg bg-[var(--color-brand)] px-4 font-semibold text-white">Assign</button>
            </form>
            <p className="mt-2 text-xs text-[var(--color-muted)]">
              Or assign in bulk from <Link className="underline" href="/admin/products">Products</Link> (Bulk actions → Assign owner).
            </p>
            <div className="mt-4 overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--color-surface)]">
                  <tr>{["Product", "GlycoDepot SKU", "Vendor cat. no.", "Packs", ""].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {products.length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-[var(--color-muted)]">No listings yet.</td></tr>
                  ) : products.map((p) => (
                    <tr key={String(p.id)} className="border-t">
                      <td className="px-3 py-2 font-medium">
                        <Link className="hover:underline" href={`/admin/products/${p.id}`}>{String(p.name)}</Link>
                        {!p.is_active ? <span className="ml-2 rounded bg-gray-100 px-2 text-xs">Hidden</span> : null}
                      </td>
                      <td className="px-3 py-2">{String(p.sku ?? "—")}</td>
                      <td className="px-3 py-2">{String(p.supplier_sku ?? "—")}</td>
                      <td className="px-3 py-2">{String(p.variant_count)}</td>
                      <td className="px-3 py-2">
                        <form action={releaseProductAction}>
                          <input type="hidden" name="id" value={vendor.id} />
                          <input type="hidden" name="productId" value={String(p.id)} />
                          <button className="text-xs font-semibold text-[var(--color-muted)] hover:text-red-700">Move to admin</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <section className={box}>
            <h2 className="font-bold">How vendor drafts work</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-[var(--color-muted)]">
              <li>A quote request with this vendor&apos;s products gets a draft asking {vendor.name} for price, lead time and availability.</li>
              <li>A paid order gets a draft asking {vendor.name} to confirm the items and send a proforma invoice.</li>
              <li>Drafts never include the customer&apos;s name or contact details — only products, quantities and destination country.</li>
              <li>Each draft appears on the admin quote/order page and in the CRM webhook, where your automation sends it.</li>
            </ul>
          </section>
          <section className={box}>
            <h2 className="font-bold">Summary</h2>
            <dl className="mt-3 grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-[var(--color-muted)]">Listings</dt><dd>{vendor.product_count}</dd>
              <dt className="text-[var(--color-muted)]">Visible</dt><dd>{vendor.active_count}</dd>
              <dt className="text-[var(--color-muted)]">Status</dt><dd>{vendor.status}</dd>
              <dt className="text-[var(--color-muted)]">Code</dt><dd>{vendor.code ?? "—"}</dd>
              <dt className="text-[var(--color-muted)]">Website</dt>
              <dd>
                {vendor.website ? (
                  <a
                    href={vendor.website}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="font-semibold text-[var(--color-brand)] underline"
                  >
                    {websiteHost(vendor.website) ?? vendor.website}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
              <dt className="text-[var(--color-muted)]">Vendor ID</dt><dd className="font-mono text-xs">{vendor.id}</dd>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
