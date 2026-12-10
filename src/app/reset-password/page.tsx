import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { tokenIsValid } from "@/lib/auth";
import { ResetPasswordForm } from "../login/email-forms";
import styles from "../login/auth.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  await connection(); // link validity depends on the current time
  const { token } = await searchParams;
  const valid = token ? await tokenIsValid(token, "RESET_PASSWORD") : false;

  return (
    <main className="page theme-light">
      <div className={`container ${styles.wrap}`}>
        <section className={styles.panel} aria-labelledby="reset-title">
          {valid && token ? (
            <>
              <header>
                <h1 id="reset-title">Choose a new password</h1>
                <p>You&apos;ll be signed out of every other device.</p>
              </header>
              <ResetPasswordForm token={token} />
            </>
          ) : (
            <>
              <header>
                <h1 id="reset-title">This link has expired</h1>
                <p>Reset links work once and last 1 hour. Request a new one to continue.</p>
              </header>
              <Link href="/forgot-password" className="btn btn-primary btn-block">Request a new link</Link>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
