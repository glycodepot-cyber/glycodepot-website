import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVendor } from "@/lib/vendors/auth";
import { getVendorProduct } from "@/lib/vendors/store";
import { VendorShell, vendorHref } from "@/components/vendor/VendorShell";
import { VariantEditor } from "@/components/admin/VariantEditor";
import { saveVendorProduct } from "../../actions";

export const dynamic = "force-dynamic";

export default async function VendorProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ as?: string; saved?: string }>;
}) {
  const { id } = await params;
  const q = await searchParams;
  const session = await requireVendor(q.as);
  const data = await getVendorProduct(session.vendor.id, id);
  if (!data) notFound();
  const { product: p, variants } = data;
  const f = "mt-1 w-full rounded-lg border px-3 py-2";
  const box = "rounded-xl border bg-white p-6";
  const attributes = (p.attributes ?? {}) as Record<string, unknown>;

  return (
    <VendorShell session={session}>
      <Link href={vendorHref(session, "/vendor/products")} className="text-sm font-semibold text-[var(--color-brand)]">← My listings</Link>
      <h1 className="mt-3 text-3xl font-bold">{String(p.name)}</h1>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        {String(p.sku ?? "")} · {String(p.category_name ?? "Uncategorized")} · {p.is_active ? "Live on glycodepot.com" : "Hidden"}
      </p>
      {q.saved === "1" ? (
        <p className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-green-800">Saved. The storefront picks up changes within a few minutes.</p>
      ) : null}

      <form action={saveVendorProduct} className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <input type="hidden" name="productId" value={String(p.id)} />
        {session.preview ? <input type="hidden" name="as" value={session.vendor.id} /> : null}
        <div className="space-y-6">
          <section className={box}>
            <h2 className="text-lg font-bold">Description</h2>
            <label className="mt-4 block text-sm font-semibold">
              Short description
              <textarea className={`${f} min-h-24`} name="shortDescription" defaultValue={String(p.short_description ?? "")} />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              Full description
              <textarea className={`${f} min-h-52`} name="description" defaultValue={String(p.description ?? "")} />
            </label>
          </section>
          <VariantEditor
            variants={variants.map((v) => ({
              id: String(v.id),
              name: v.name == null ? null : String(v.name),
              sku: v.sku == null ? null : String(v.sku),
              price_cents: v.price_cents == null ? null : Number(v.price_cents),
              compare_at_price_cents: v.compare_at_price_cents == null ? null : Number(v.compare_at_price_cents),
              stock_quantity: Number(v.stock_quantity),
              is_active: Boolean(v.is_active),
            }))}
          />
          <p className="text-xs text-[var(--color-muted)]">Prices are in USD. Leave a price empty to keep that pack size quote-only.</p>
        </div>
        <aside className="space-y-6">
          <section className={box}>
            <h2 className="font-bold">Inventory</h2>
            <label className="mt-4 block text-sm font-semibold">
              Pack sizes / unit
              <input className={f} name="unit" defaultValue={String(p.unit ?? "")} />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              Stock on hand
              <input className={f} type="number" min="0" name="stockQuantity" defaultValue={String(p.stock_quantity ?? 0)} />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              Tags
              <input className={f} name="tags" defaultValue={Array.isArray(p.tags) ? p.tags.join(", ") : ""} />
            </label>
            <button className="mt-5 w-full rounded-full bg-[var(--color-brand)] px-6 py-3 font-semibold text-white">Save changes</button>
          </section>
          {Object.keys(attributes).length ? (
            <section className={box}>
              <h2 className="font-bold">Specifications</h2>
              <p className="mt-1 text-xs text-[var(--color-muted)]">Ask GlycoDepot to change these.</p>
              <dl className="mt-3 space-y-2 text-sm">
                {Object.entries(attributes).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[var(--color-muted)]">{k}</dt>
                    <dd>{String(v)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
        </aside>
      </form>
    </VendorShell>
  );
}
