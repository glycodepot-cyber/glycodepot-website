"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getDb } from "@/lib/db";
import {
  assignProductsToVendor,
  createVendor,
  updateVendor,
  type VendorInput,
} from "@/lib/vendors/store";

function vendorInput(form: FormData): VendorInput {
  const text = (key: string) => String(form.get(key) ?? "").trim();
  const name = text("name");
  if (!name) throw new Error("Company name is required.");
  return {
    name,
    legalName: text("legalName"),
    contactName: text("contactName"),
    contactEmail: text("contactEmail"),
    ccEmails: text("ccEmails"),
    phone: text("phone"),
    website: text("website"),
    country: text("country"),
    status: text("status") === "paused" ? "paused" : "active",
    notes: text("notes"),
    code: text("code"),
  };
}

const message = (error: unknown) => encodeURIComponent(error instanceof Error ? error.message : "Could not save vendor.");

export async function createVendorAction(form: FormData) {
  await requireAdmin();
  let id: string;
  try {
    id = await createVendor(vendorInput(form));
  } catch (error) {
    redirect(`/admin/vendors?error=${message(error)}`);
  }
  revalidatePath("/admin/vendors");
  redirect(`/admin/vendors/${id}?created=1`);
}

export async function updateVendorAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  try {
    await updateVendor(id, vendorInput(form));
  } catch (error) {
    redirect(`/admin/vendors/${id}?error=${message(error)}`);
  }
  revalidatePath("/admin/vendors");
  redirect(`/admin/vendors/${id}?saved=1`);
}

/** Assigns products to this vendor by GlycoDepot SKU (comma, space or line separated). */
export async function assignBySkuAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  const skus = String(form.get("skus") ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const rows = skus.length ? await getDb()`SELECT id FROM products WHERE sku = ANY(${skus})` : [];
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
