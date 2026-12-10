import Link from "next/link";

import { getCurrentCustomer } from "@/lib/auth";
import { SignOutButton } from "./sign-out-button";

export async function AccountNav() {
  const customer = await getCurrentCustomer();
  if (!customer) return <Link href="/login">Sign in</Link>;
  return (
    <>
      <Link href="/account">My bookings</Link>
      <SignOutButton name={customer.displayName} />
    </>
  );
}
