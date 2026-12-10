import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentCustomer, safeNextPath } from "@/lib/auth";
import { AuthForm } from "./auth-form";
import styles from "./auth.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  if (await getCurrentCustomer()) redirect(next);

  return (
    <main className="page theme-light">
      <div className={`container ${styles.wrap}`}>
        <section className={styles.panel} aria-labelledby="auth-title">
          <header>
            <h1 id="auth-title">Sign in</h1>
            <p>Sign in to book seats and see your tickets.</p>
          </header>
          <AuthForm mode="login" next={next} />
        </section>
      </div>
    </main>
  );
}
