import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { getDb } from "@/lib/db";
import { listVendors } from "@/lib/vendors/store";
import { VendorFields } from "@/components/admin/VendorFields";
import { createVendorAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function AdminVendorsPage() {
  await requireAdmin();
  const vendors = await listVendors();
  const [owned] = await getDb()`SELECT count(*) FILTER (WHERE vendor_id IS NULL)::int AS admin_count FROM products`;

  return (
    <div>
      <h1 className="text-3xl font-bold">Vendors</h1>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        Each listing belongs to one owner. GlycoDepot (admin) owns every product that existed before vendors;
        new supplier listings are assigned to a vendor. Back office only — the storefront does not change.
      </p>

      <div className="mt-6 overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--color-surface)]">
            <tr>
              {["Vendor", "Status", "Listings", "Visible", "Dashboard users", "Contact", ""].map((h) => (
                <th key={h} className="px-4 py-3">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t bg-[var(--color-surface)]/40">
              <td className="px-4 py-3 font-semibold">GlycoDepot (admin)</td>
              <td className="px-4 py-3">—</td>
              <td className="px-4 py-3">
                <Link className="text-[var(--color-brand)]" href="/admin/products?vendor=admin">
                  {Number(owned.admin_count).toLocaleString()}
                </Link>
              </td>
              <td className="px-4 py-3" colSpan={4}>Managed by staff</td>
            </tr>
            {vendors.map((v) => (
              <tr key={v.id} className="border-t">
                <td className="px-4 py-3 font-semibold">
                  {v.name}
                  {v.legal_name && v.legal_name !== v.name ? (
                    <div className="text-xs font-normal text-[var(--color-muted)]">{v.legal_name}</div>
                  ) : null}
                </td>
                <td className="px-4 py-3">
                  <span className={`rounded px-2 py-0.5 text-xs ${v.status === "active" ? "bg-green-50 text-green-800" : "bg-gray-100"}`}>
                    {v.status}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <Link className="text-[var(--color-brand)]" href={`/admin/products?vendor=${v.id}`}>{v.product_count}</Link>
                </td>
                <td className="px-4 py-3">{v.active_count}</td>
                <td className="px-4 py-3">{v.user_count}</td>
                <td className="px-4 py-3">{v.contact_email ?? "—"}</td>
                <td className="px-4 py-3">
                  <Link className="font-semibold text-[var(--color-brand)]" href={`/admin/vendors/${v.id}`}>Manage</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="mt-8 max-w-4xl rounded-xl border bg-white p-6">
        <h2 className="text-lg font-bold">Add vendor</h2>
        <form action={createVendorAction} className="mt-4 grid gap-5">
          <VendorFields />
          <div>
            <button className="rounded-lg bg-[var(--color-brand)] px-5 py-2.5 font-semibold text-white">Create vendor</button>
          </div>
        </form>
      </section>
    </div>
  );
}
