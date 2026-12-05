import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { getDb } from "@/lib/db";
import { listVendors } from "@/lib/vendors/store";
import { VendorFields } from "@/components/admin/VendorFields";
import { createVendorAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function AdminVendorsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireAdmin();
  const { error } = await searchParams;
  const vendors = await listVendors();
  const [owned] = await getDb()`SELECT count(*) FILTER (WHERE vendor_id IS NULL)::int AS admin_count FROM products`;

  return (
    <div>
      <h1 className="text-3xl font-bold">Vendors</h1>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        Each listing belongs to one owner. GlycoDepot (admin) owns every product that existed before vendors;
        new supplier listings are assigned to a vendor. When a quote request or paid order includes a vendor&apos;s
        products, a draft email to that vendor is added to the admin record and sent to the CRM webhook.
        Vendors have no login.
      </p>
      {error ? <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-red-800">{error}</p> : null}

      <div className="mt-6 overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--color-surface)]">
            <tr>
              {["Vendor", "Status", "Listings", "Visible", "Purchasing email", ""].map((h) => (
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
              <td className="px-4 py-3" colSpan={3}>No vendor email</td>
            </tr>
            {vendors.map((v) => (
              <tr key={v.id} className="border-t">
                <td className="px-4 py-3 font-semibold">
                  {v.code ? (
                    <span className="mr-2 rounded bg-[var(--color-surface)] px-2 py-0.5 font-mono text-xs align-middle">
                      {v.code}
                    </span>
                  ) : null}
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
                <td className="px-4 py-3">
                  {v.contact_email ?? <span className="font-semibold text-amber-700">Missing — drafts have no recipient</span>}
                </td>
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
