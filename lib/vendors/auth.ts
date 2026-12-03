import "server-only";

import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { currentEmail, getStaff } from "@/lib/admin/auth";
import { getVendor, vendorForEmail, type Vendor } from "./store";

export type VendorSession = {
  email: string;
  vendor: Vendor;
  /** True when a GlycoDepot administrator is viewing the vendor dashboard. */
  preview: boolean;
};

/**
 * Signed-in vendor user, scoped to exactly one vendor. An administrator may
 * open any vendor's dashboard with ?as=<vendorId> (read and edit, flagged as
 * preview). Everyone else is sent away.
 */
export async function requireVendor(asVendorId?: string): Promise<VendorSession> {
  const { userId } = await auth();
  if (!userId) redirect("/my-account");
  const who = await currentEmail();
  if (!who) redirect("/");

  if (asVendorId) {
    const staff = await getStaff();
    if (staff?.role === "admin") {
      const vendor = await getVendor(asVendorId);
      if (vendor) return { email: who.email, vendor, preview: true };
    }
  }

  const vendor = await vendorForEmail(who.email);
  if (vendor && vendor.status === "active") return { email: who.email, vendor, preview: false };

  const staff = await getStaff();
  if (staff) redirect("/admin/vendors");
  redirect("/");
}
