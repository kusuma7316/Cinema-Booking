import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { tokenIsValid } from "@/lib/auth";
import { ResetPasswordForm } from "../login/email-forms";
import styles from "../login/auth.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; done?: string }> }) {
  await connection(); // link validity depends on the current time
  const { token, done } = await searchParams;
  const valid = token ? await tokenIsValid(token, "RESET_PASSWORD") : false;

  return (
    <main className="page theme-light">
      <div className={`container ${styles.wrap}`}>
        <section className={styles.panel}>
          {done ? (
            <>
              <header>
                <h1>Password changed</h1>
                <p>Your password has been changed and you&apos;re signed in. Any other devices have been signed out.</p>
              </header>
              <Link href="/productions" className="btn btn-primary btn-block">Continue</Link>
            </>
          ) : valid && token ? (
            <>
              <header>
                <h1>Choose a new password</h1>
                <p>You&apos;ll be signed out of every other device.</p>
              </header>
              <ResetPasswordForm token={token} />
            </>
          ) : (
            <>
              <header>
                <h1>This link has expired</h1>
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
