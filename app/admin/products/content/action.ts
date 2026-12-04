"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/admin/auth";
import { attachProductImages, updateProductCopy, type CopyRow } from "@/lib/admin/content-import";

const PAGE = "/admin/products/content";

function csvRows(text: string) {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quote = false;
      else field += char;
    } else if (char === '"') quote = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((cell) => cell.trim())) out.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim())) out.push(row);
  if (quote) throw new Error("Unclosed quoted CSV value");
  return out;
}

async function runCopy(form: FormData) {
  await requireStaff();
  const file = form.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".csv") || file.size > 5_000_000)
    redirect(`${PAGE}?error=Choose+a+CSV+file+under+5MB`);

  const records = csvRows(await file.text());
  const headers =
    records.shift()?.map((header) => header.trim().replace(/^\uFEFF/, "").toLowerCase()) ?? [];
  for (const required of ["sku", "short_description", "description"])
    if (!headers.includes(required)) redirect(`${PAGE}?error=Required+columns+missing`);
  if (!records.length || records.length > 100) redirect(`${PAGE}?error=Choose+1%E2%80%93100+rows`);

  const rows: CopyRow[] = records.map((cells, index) => {
    const row = Object.fromEntries(headers.map((header, column) => [header, cells[column] ?? ""]));
    const sku = String(row.sku ?? "").trim();
    if (!sku) throw new Error(`Row ${index + 2} has no SKU`);
    return {
      sku,
      shortDescription: String(row.short_description ?? "").trim(),
      description: String(row.description ?? "").trim(),
      seoTitle: String(row.seo_title ?? "").trim(),
      seoDescription: String(row.seo_description ?? "").trim(),
      focusKeyword: String(row.focus_keyword ?? "").trim(),
    };
  });

  const result = await updateProductCopy(rows);
  revalidatePath("/products");
  revalidatePath("/admin/products");
  redirect(`${PAGE}?updated=${result.updated}&missing=${result.missing.length}`);
}

async function runImages(form: FormData) {
  await requireStaff();
  const files = form.getAll("files").filter((file): file is File => file instanceof File && file.size > 0);
  if (!files.length) redirect(`${PAGE}?error=Choose+the+image+files+to+upload`);

  const bytes = files.reduce((total, file) => total + file.size, 0);
  if (bytes > 3_200_000)
    redirect(
      `${PAGE}?error=${encodeURIComponent(
        `That batch is ${(bytes / 1048576).toFixed(1)} MB. Keep each upload under 3 MB — about 25 images — then upload the rest.`,
      )}`,
    );

  const result = await attachProductImages(files);
  revalidatePath("/products");
  revalidatePath("/admin/products");
  const failed = result.failed.length
    ? `&failed=${encodeURIComponent(result.failed.slice(0, 3).join(" · "))}`
    : "";
  redirect(
    `${PAGE}?uploaded=${result.uploaded}&skipped=${result.skipped}&unmatched=${result.unmatched.length}${failed}`,
  );
}

export async function importContent(form: FormData) {
  try {
    await runCopy(form);
  } catch (error) {
    const digest = (error as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) throw error;
    const message = error instanceof Error ? error.message : "Content import failed";
    redirect(`${PAGE}?error=${encodeURIComponent(message)}`);
  }
}

export async function importImages(form: FormData) {
  try {
    await runImages(form);
  } catch (error) {
    const digest = (error as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) throw error;
    const message = error instanceof Error ? error.message : "Image upload failed";
    redirect(`${PAGE}?error=${encodeURIComponent(message)}`);
  }
}
