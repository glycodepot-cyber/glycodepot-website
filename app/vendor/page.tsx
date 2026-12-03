import Link from "next/link";
import { requireVendor } from "@/lib/vendors/auth";
import { getVendorSummary, listVendorProducts } from "@/lib/vendors/store";
import { VendorShell, vendorHref } from "@/components/vendor/VendorShell";

export const dynamic = "force-dynamic";

export default async function VendorDashboardPage({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const session = await requireVendor((await searchParams).as);
  const [summary, products] = await Promise.all([
    getVendorSummary(session.vendor.id),
    listVendorProducts(session.vendor.id),
  ]);
  const recent = [...products]
    .filter((p) => p.vendor_updated_at)
    .sort((a, b) => String(b.vendor_updated_at).localeCompare(String(a.vendor_updated_at)))
    .slice(0, 5);
  const cards = [
    { label: "Listings", value: summary.total, href: "/vendor/products" },
    { label: "Visible on glycodepot.com", value: summary.active },
    { label: "Hidden / in review", value: summary.hidden },
    { label: "Quote-only", value: summary.rfq },
  ];

  return (
    <VendorShell session={session}>
      <h1 className="text-3xl font-bold">Welcome, {session.vendor.name}</h1>
      <p className="mt-2 text-sm text-[var(--color-muted)]">
        Keep your listings on GlycoDepot accurate: descriptions, pack sizes, prices and stock.
        Product names, catalogue numbers, categories and visibility are managed by the GlycoDepot team.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const body = (
            <>
              <div className="text-sm text-gray-500">{c.label}</div>
              <div className="mt-2 text-3xl font-bold">{c.value}</div>
            </>
          );
          return c.href ? (
            <Link key={c.label} href={vendorHref(session, c.href)} className="rounded-xl border bg-white p-5 hover:border-green-800">{body}</Link>
          ) : (
            <div key={c.label} className="rounded-xl border bg-white p-5">{body}</div>
          );
        })}
      </div>

      <section className="mt-8 rounded-xl border bg-white p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Recently updated by you</h2>
          <Link href={vendorHref(session, "/vendor/products")} className="text-sm font-semibold text-[var(--color-brand)]">All listings →</Link>
        </div>
        {recent.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--color-muted)]">No edits yet.</p>
        ) : (
          <ul className="mt-3 divide-y text-sm">
            {recent.map((p) => (
              <li key={String(p.id)} className="flex justify-between py-2">
                <Link href={vendorHref(session, `/vendor/products/${p.id}`)} className="font-medium hover:underline">{String(p.name)}</Link>
                <span className="text-[var(--color-muted)]">{new Date(String(p.vendor_updated_at)).toLocaleString("en-US")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </VendorShell>
  );
}
