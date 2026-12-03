import Link from "next/link";
import { requireVendor } from "@/lib/vendors/auth";
import { listVendorProducts } from "@/lib/vendors/store";
import { VendorShell, vendorHref } from "@/components/vendor/VendorShell";

export const dynamic = "force-dynamic";

export default async function VendorProductsPage({ searchParams }: { searchParams: Promise<{ as?: string; q?: string }> }) {
  const q = await searchParams;
  const session = await requireVendor(q.as);
  const products = await listVendorProducts(session.vendor.id, q.q ?? "");

  return (
    <VendorShell session={session}>
      <h1 className="text-3xl font-bold">My listings</h1>
      <p className="mt-1 text-sm text-[var(--color-muted)]">{products.length} products listed on GlycoDepot under {session.vendor.name}.</p>
      <form className="mt-6 flex gap-3">
        {session.preview ? <input type="hidden" name="as" value={session.vendor.id} /> : null}
        <input name="q" defaultValue={q.q ?? ""} placeholder="Search name or catalogue number" className="h-11 grow rounded-lg border bg-white px-4" />
        <button className="rounded-lg bg-[var(--color-brand)] px-5 font-semibold text-white">Search</button>
      </form>
      <div className="mt-4 overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--color-surface)]">
            <tr>{["Product", "Catalogue no.", "Category", "Packs", "Status", "Last edit", ""].map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr>
          </thead>
          <tbody>
            {products.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-[var(--color-muted)]">No listings found.</td></tr>
            ) : products.map((p) => (
              <tr key={String(p.id)} className="border-t">
                <td className="max-w-sm px-4 py-3 font-medium">{String(p.name)}</td>
                <td className="px-4 py-3">{String(p.sku ?? "—")}</td>
                <td className="px-4 py-3">{String(p.category_name ?? "—")}</td>
                <td className="px-4 py-3">{String(p.variant_count)}</td>
                <td className="px-4 py-3">
                  {p.is_active ? <span className="rounded bg-green-50 px-2 py-0.5 text-xs text-green-800">Live</span> : <span className="rounded bg-gray-100 px-2 py-0.5 text-xs">Hidden</span>}
                  {p.is_rfq ? <span className="ml-1 rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-800">Quote</span> : null}
                </td>
                <td className="px-4 py-3 text-xs">{p.vendor_updated_at ? new Date(String(p.vendor_updated_at)).toLocaleDateString("en-US") : "—"}</td>
                <td className="px-4 py-3">
                  <Link className="font-semibold text-[var(--color-brand)]" href={vendorHref(session, `/vendor/products/${p.id}`)}>Edit</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </VendorShell>
  );
}
