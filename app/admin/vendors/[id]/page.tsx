import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getVendor, listVendorProducts, listVendorUsers } from "@/lib/vendors/store";
import { VendorFields } from "@/components/admin/VendorFields";
import {
  addVendorUserAction,
  assignBySkuAction,
  releaseProductAction,
  removeVendorUserAction,
  updateVendorAction,
} from "../actions";

export const dynamic = "force-dynamic";

type Search = {
  created?: string;
  saved?: string;
  user?: string;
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
  const [users, products] = await Promise.all([listVendorUsers(id), listVendorProducts(id)]);
  const box = "rounded-xl border bg-white p-6";
  const notice =
    q.created ? "Vendor created." :
    q.saved ? "Vendor saved." :
    q.user === "added" ? "Dashboard user added." :
    q.user === "removed" ? "Dashboard user removed." :
    q.assigned ? `Assigned ${q.assigned} of ${q.requested} SKUs to ${vendor.name}.` :
    q.released ? "Listing moved back to GlycoDepot (admin)." : null;

  return (
    <div>
      <Link href="/admin/vendors" className="text-sm font-semibold text-[var(--color-brand)]">← Vendors</Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">{vendor.name}</h1>
        <Link
          href={`/vendor?as=${vendor.id}`}
          className="rounded-lg border border-[var(--color-brand)] px-4 py-2 font-semibold text-[var(--color-brand)]"
        >
          Open vendor dashboard
        </Link>
      </div>
      {notice ? <p className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-green-800">{notice}</p> : null}
      {q.error ? <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-red-800">{q.error}</p> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <section className={box}>
            <h2 className="text-lg font-bold">Listings ({products.length})</h2>
            <form action={assignBySkuAction} className="mt-4 flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={vendor.id} />
              <label className="grow text-sm font-semibold">
                Assign existing products by SKU
                <input name="skus" placeholder="GDA-30-SUP-001, GDA-30-SUP-002" className="mt-1 h-11 w-full rounded-lg border px-3 font-normal" />
              </label>
              <button className="h-11 rounded-lg bg-[var(--color-brand)] px-4 font-semibold text-white">Assign</button>
            </form>
            <p className="mt-2 text-xs text-[var(--color-muted)]">
              You can also assign in bulk from <Link className="underline" href="/admin/products">Products</Link> (Bulk actions → Assign owner).
            </p>
            <div className="mt-4 overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--color-surface)]">
                  <tr>{["Product", "SKU", "Category", "Packs", "Vendor edit", ""].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {products.length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-[var(--color-muted)]">No listings yet.</td></tr>
                  ) : products.map((p) => (
                    <tr key={String(p.id)} className="border-t">
                      <td className="px-3 py-2 font-medium">
                        <Link className="hover:underline" href={`/admin/products/${p.id}`}>{String(p.name)}</Link>
                        {!p.is_active ? <span className="ml-2 rounded bg-gray-100 px-2 text-xs">Hidden</span> : null}
                      </td>
                      <td className="px-3 py-2">{String(p.sku ?? "—")}</td>
                      <td className="px-3 py-2">{String(p.category_name ?? "—")}</td>
                      <td className="px-3 py-2">{String(p.variant_count)}</td>
                      <td className="px-3 py-2 text-xs">{p.vendor_updated_at ? new Date(String(p.vendor_updated_at)).toLocaleDateString("en-US") : "—"}</td>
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

          <section className={box}>
            <h2 className="text-lg font-bold">Vendor profile</h2>
            <form action={updateVendorAction} className="mt-4 grid gap-5">
              <input type="hidden" name="id" value={vendor.id} />
              <VendorFields vendor={vendor} />
              <div><button className="rounded-lg bg-[var(--color-brand)] px-5 py-2.5 font-semibold text-white">Save vendor</button></div>
            </form>
          </section>
        </div>

        <aside className="space-y-6">
          <section className={box}>
            <h2 className="font-bold">Dashboard access</h2>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              People who sign in at glycodepot.com/my-account with one of these emails land on this vendor&apos;s dashboard at /vendor.
              They see and edit only this vendor&apos;s listings.
            </p>
            <ul className="mt-4 space-y-2 text-sm">
              {users.length === 0 ? <li className="text-[var(--color-muted)]">No users yet.</li> : users.map((u) => (
                <li key={String(u.email)} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
                  <span className="truncate">{String(u.email)}{u.name ? <span className="text-[var(--color-muted)]"> · {String(u.name)}</span> : null}</span>
                  <form action={removeVendorUserAction}>
                    <input type="hidden" name="id" value={vendor.id} />
                    <input type="hidden" name="email" value={String(u.email)} />
                    <button className="text-xs font-semibold text-red-700">Remove</button>
                  </form>
                </li>
              ))}
            </ul>
            <form action={addVendorUserAction} className="mt-4 grid gap-2">
              <input type="hidden" name="id" value={vendor.id} />
              <input required type="email" name="email" placeholder="name@vendor.com" className="h-10 rounded-lg border px-3 text-sm" />
              <input name="userName" placeholder="Name (optional)" className="h-10 rounded-lg border px-3 text-sm" />
              <button className="h-10 rounded-lg border border-[var(--color-brand)] font-semibold text-[var(--color-brand)]">Add user</button>
            </form>
          </section>
          <section className={box}>
            <h2 className="font-bold">Summary</h2>
            <dl className="mt-3 grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-[var(--color-muted)]">Listings</dt><dd>{vendor.product_count}</dd>
              <dt className="text-[var(--color-muted)]">Visible</dt><dd>{vendor.active_count}</dd>
              <dt className="text-[var(--color-muted)]">Status</dt><dd>{vendor.status}</dd>
              <dt className="text-[var(--color-muted)]">Vendor ID</dt><dd className="font-mono text-xs">{vendor.id}</dd>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
