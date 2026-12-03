"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import {
  addVendorUser,
  assignProductsToVendor,
  createVendor,
  removeVendorUser,
  updateVendor,
  type VendorInput,
} from "@/lib/vendors/store";

function vendorInput(form: FormData): VendorInput {
  const text = (key: string) => String(form.get(key) ?? "").trim();
  const name = text("name");
  if (!name) throw new Error("Vendor name is required.");
  return {
    name,
    legalName: text("legalName"),
    contactName: text("contactName"),
    contactEmail: text("contactEmail"),
    phone: text("phone"),
    website: text("website"),
    country: text("country"),
    status: text("status") === "paused" ? "paused" : "active",
    notes: text("notes"),
  };
}

export async function createVendorAction(form: FormData) {
  await requireAdmin();
  const id = await createVendor(vendorInput(form));
  revalidatePath("/admin/vendors");
  redirect(`/admin/vendors/${id}?created=1`);
}

export async function updateVendorAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  await updateVendor(id, vendorInput(form));
  revalidatePath("/admin/vendors");
  redirect(`/admin/vendors/${id}?saved=1`);
}

export async function addVendorUserAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  try {
    await addVendorUser(id, String(form.get("email") ?? ""), String(form.get("userName") ?? ""));
  } catch (error) {
    redirect(`/admin/vendors/${id}?error=${encodeURIComponent((error as Error).message)}`);
  }
  redirect(`/admin/vendors/${id}?user=added`);
}

export async function removeVendorUserAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  await removeVendorUser(id, String(form.get("email") ?? ""));
  redirect(`/admin/vendors/${id}?user=removed`);
}

/** Assigns products to this vendor by SKU (one per line or comma-separated). */
export async function assignBySkuAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  const skus = String(form.get("skus") ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const { getDb } = await import("@/lib/db");
  const rows = skus.length
    ? await getDb()`SELECT id FROM products WHERE sku = ANY(${skus})`
    : [];
  await assignProductsToVendor(rows.map((r) => String(r.id)), id);
  revalidatePath("/admin/products");
  redirect(`/admin/vendors/${id}?assigned=${rows.length}&requested=${skus.length}`);
}

export async function releaseProductAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  await assignProductsToVendor([String(form.get("productId") ?? "")], null);
  revalidatePath("/admin/products");
  redirect(`/admin/vendors/${id}?released=1`);
}
