import Link from "next/link";

import { isAdmin } from "@/lib/admin";
import { getCurrentCustomer } from "@/lib/auth";
import { SignOutButton } from "./sign-out-button";

export async function AccountNav() {
  const customer = await getCurrentCustomer();
  if (!customer) return <Link href="/login">Sign in</Link>;
  return (
    <>
      {isAdmin(customer) && <Link href="/admin">Admin</Link>}
      <Link href="/account">My bookings</Link>
      <SignOutButton name={customer.displayName} />
    </>
  );
}
