import "server-only";

import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

function configuredEmails(
  key: "ADMIN_EMAILS" | "PRODUCT_MANAGER_EMAILS",
): Set<string> {
  return new Set(
    (process.env[key] ?? "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

export type StaffRole = "admin" | "product_manager";

export async function currentEmail(): Promise<{ userId: string; email: string } | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const user = await currentUser();
  const email =
    user?.emailAddresses.find((item) => item.id === user.primaryEmailAddressId)
      ?.emailAddress ?? user?.emailAddresses[0]?.emailAddress;
  return email ? { userId, email: email.toLowerCase() } : null;
}

/** The signed-in staff member, or null. Never redirects. */
export async function getStaff(): Promise<{
  userId: string;
  email: string;
  role: StaffRole;
} | null> {
  const who = await currentEmail();
  if (!who) return null;
  if (configuredEmails("ADMIN_EMAILS").has(who.email)) return { ...who, role: "admin" };
  if (configuredEmails("PRODUCT_MANAGER_EMAILS").has(who.email)) return { ...who, role: "product_manager" };
  return null;
}

export async function requireStaff(): Promise<{
  userId: string;
  email: string;
  role: StaffRole;
}> {
  const { userId } = await auth();
  if (!userId) redirect("/my-account");
  const staff = await getStaff();
  if (!staff) redirect("/");
  return staff;
}

export async function requireAdmin(): Promise<{
  userId: string;
  email: string;
}> {
  const staff = await requireStaff();
  if (staff.role !== "admin") redirect("/admin/products");
  return { userId: staff.userId, email: staff.email };
}
