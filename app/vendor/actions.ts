"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireVendor } from "@/lib/vendors/auth";
import { updateVendorProduct } from "@/lib/vendors/store";

function cents(value: FormDataEntryValue | null): number | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const amount = Number(text);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Invalid price");
  return Math.round(amount * 100);
}

const whole = (value: FormDataEntryValue | null) => {
  const n = Math.floor(Number(value ?? 0));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export async function saveVendorProduct(form: FormData) {
  const asVendor = String(form.get("as") ?? "") || undefined;
  // Ownership is re-checked from the signed-in user, never from the form.
  const session = await requireVendor(asVendor);
  const productId = String(form.get("productId") ?? "");
  const variantIds = form.getAll("variantId").map(String);
  await updateVendorProduct(session.vendor.id, productId, {
    shortDescription: String(form.get("shortDescription") ?? "").trim(),
    description: String(form.get("description") ?? "").trim(),
    unit: String(form.get("unit") ?? "").trim(),
    stockQuantity: whole(form.get("stockQuantity")),
    tags: String(form.get("tags") ?? "").split(",").map((t) => t.trim()).filter(Boolean),
    variants: variantIds.map((id, index) => ({
      id,
      name: String(form.get(`variantName:${index}`) ?? ""),
      sku: String(form.get(`variantSku:${index}`) ?? ""),
      priceCents: cents(form.get(`variantPrice:${index}`)),
      compareAtPriceCents: cents(form.get(`variantCompareAtPrice:${index}`)),
      stockQuantity: whole(form.get(`variantStock:${index}`)),
      isActive: form.get(`variantActive:${index}`) === "on",
    })),
    deleteVariantIds: form.getAll("deleteVariantId").map(String).filter(Boolean),
  });
  revalidatePath("/products");
  revalidatePath("/products/[category]/[slug]", "page");
  const suffix = session.preview ? `&as=${encodeURIComponent(session.vendor.id)}` : "";
  redirect(`/vendor/products/${productId}?saved=1${suffix}`);
}
