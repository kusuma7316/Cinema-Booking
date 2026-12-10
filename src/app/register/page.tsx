import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentCustomer, safeNextPath } from "@/lib/auth";
import { AuthForm } from "../login/auth-form";
import styles from "../login/auth.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Create an account" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  if (await getCurrentCustomer()) redirect(next);

  return (
    <main className="page theme-light">
      <div className={`container ${styles.wrap}`}>
        <section className={styles.panel} aria-labelledby="auth-title">
          <header>
            <h1 id="auth-title">Create an account</h1>
            <p>One account keeps your bookings and tickets together.</p>
          </header>
          <AuthForm mode="register" next={next} />
        </section>
      </div>
    </main>
  );
}
