import Link from "next/link";
import type { VendorSession } from "@/lib/vendors/auth";

/** Builds a /vendor link that keeps an administrator's ?as= preview. */
export function vendorHref(session: VendorSession, path: string): string {
  if (!session.preview) return path;
  return `${path}${path.includes("?") ? "&" : "?"}as=${encodeURIComponent(session.vendor.id)}`;
}

export function VendorShell({ session, children }: { session: VendorSession; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--color-surface)]">
      {session.preview ? (
        <div className="bg-amber-100 px-6 py-2 text-center text-sm text-amber-900">
          Admin preview of {session.vendor.name}&apos;s dashboard. Edits you make here are saved for real.{" "}
          <Link href={`/admin/vendors/${session.vendor.id}`} className="font-semibold underline">Back to admin</Link>
        </div>
      ) : null}
      <header className="border-b border-[var(--color-border)] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex flex-wrap items-center gap-6">
            <Link href={vendorHref(session, "/vendor")} className="font-bold text-[var(--color-brand)]">
              GlycoDepot Vendor Hub
            </Link>
            <Link href={vendorHref(session, "/vendor")} className="text-sm font-medium">Dashboard</Link>
            <Link href={vendorHref(session, "/vendor/products")} className="text-sm font-medium">My listings</Link>
          </div>
          <span className="text-xs text-[var(--color-muted)]">
            {session.vendor.name} · {session.email}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-8">{children}</main>
    </div>
  );
}
