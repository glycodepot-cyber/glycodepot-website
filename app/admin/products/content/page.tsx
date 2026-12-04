import Link from "next/link";
import { requireStaff } from "@/lib/admin/auth";
import { manifestSize } from "@/lib/admin/content-import";
import { getDb } from "@/lib/db";
import { importContent, importImages } from "./action";

export const dynamic = "force-dynamic";
// Each image is one Blob upload, so give a full batch room to finish.
export const maxDuration = 60;

type Params = {
  updated?: string;
  missing?: string;
  uploaded?: string;
  skipped?: string;
  unmatched?: string;
  failed?: string;
  error?: string;
};

export default async function ListingContentPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireStaff();
  const params = await searchParams;
  const sql = getDb();
  const rows = (await sql`SELECT
      (count(*))::int AS total,
      (count(*) FILTER (WHERE description IS NOT NULL AND description NOT LIKE '%Request a quote to confirm%'))::int AS copy_done,
      (count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM product_images image
        WHERE image.product_id = products.id AND image.src <> '/Glycodepot_Logo.jpeg'
      )))::int AS images_missing
    FROM products WHERE sku LIKE 'GDA-30-SUP-%'`) as Array<{
    total: number;
    copy_done: number;
    images_missing: number;
  }>;
  const stats = rows[0] ?? { total: 0, copy_done: 0, images_missing: 0 };
  const imagesDone = Math.max(0, stats.total - stats.images_missing);

  return (
    <div className="max-w-3xl">
      <Link href="/admin/products" className="text-sm font-semibold text-[var(--color-brand)]">
        ← Products
      </Link>
      <h1 className="mt-3 text-3xl font-bold">Listing copy & images</h1>
      <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
        Supplier listings were created from a six-column CSV, so they went live with placeholder copy and the
        GlycoDepot logo. These two uploads fill both in, matched by GlycoDepot SKU. Nothing is priced: every listing
        stays quote-only.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-white p-4">
          <p className="text-2xl font-bold">
            {stats.copy_done}/{stats.total}
          </p>
          <p className="text-sm text-[var(--color-muted)]">listings with real copy</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-2xl font-bold">
            {imagesDone}/{stats.total}
          </p>
          <p className="text-sm text-[var(--color-muted)]">listings with supplier images</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-2xl font-bold">{manifestSize()}</p>
          <p className="text-sm text-[var(--color-muted)]">images in the manifest</p>
        </div>
      </div>

      {params.error && (
        <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-red-800">{params.error}</p>
      )}
      {params.updated && (
        <p className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-green-800">
          Copy written to {params.updated} listings; {params.missing ?? "0"} SKUs not found.
        </p>
      )}
      {params.uploaded && (
        <p className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-green-800">
          Uploaded {params.uploaded} images; {params.skipped ?? "0"} already attached;{" "}
          {params.unmatched ?? "0"} files not in the manifest.
        </p>
      )}
      {params.failed && (
        <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-amber-900">Upload errors: {params.failed}</p>
      )}

      <section className="mt-6 rounded-xl border bg-white p-6">
        <h2 className="text-xl font-bold">1. Descriptions and SEO copy</h2>
        <p className="mt-1 text-sm leading-6 text-[var(--color-muted)]">
          Upload <code>docs/glyconovo-content.csv</code>. Columns: sku, short_description, description, seo_title,
          seo_description, focus_keyword. Rows are matched to existing products by SKU; unknown SKUs are reported and
          skipped, never created.
        </p>
        <form action={importContent} className="mt-4 grid gap-4">
          <label className="grid gap-2 text-sm font-semibold">
            Copy CSV
            <input required type="file" name="file" accept=".csv,text/csv" className="font-normal" />
          </label>
          <button className="w-fit rounded-lg bg-[var(--color-brand)] px-5 py-2.5 font-semibold text-white">
            Write copy
          </button>
        </form>
      </section>

      <section className="mt-6 rounded-xl border bg-white p-6">
        <h2 className="text-xl font-bold">2. Supplier images</h2>
        <p className="mt-1 text-sm leading-6 text-[var(--color-muted)]">
          Select the JPEGs from the unzipped <code>images</code> folder. The filename decides the product and the alt
          text, and each file is uploaded to Vercel Blob so nothing is hotlinked from the supplier. Vercel caps a
          request at 4.5 MB and a function at 60 seconds, so upload in batches of about 25 files (under 3 MB) and
          repeat until the counter above reaches{" "}
          {stats.total}/{stats.total}.
        </p>
        <form action={importImages} className="mt-4 grid gap-4">
          <label className="grid gap-2 text-sm font-semibold">
            Image files
            <input
              required
              multiple
              type="file"
              name="files"
              accept="image/jpeg,image/png,image/webp"
              className="font-normal"
            />
          </label>
          <button className="w-fit rounded-lg bg-[var(--color-brand)] px-5 py-2.5 font-semibold text-white">
            Upload batch
          </button>
        </form>
      </section>
    </div>
  );
}
