import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { getCurrentCustomer, safeNextPath, verifyEmail } from "@/lib/auth";
import { ResendVerificationButton } from "../login/email-forms";
import styles from "../login/auth.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Confirm your email" };

type Props = { searchParams: Promise<{ token?: string; next?: string }> };

export default async function VerifyEmailPage({ searchParams }: Props) {
  await connection(); // uses a link once and writes to the database: always per request
  const { token, next: rawNext } = await searchParams;
  const next = safeNextPath(rawNext);
  const verified = token ? await verifyEmail(token) : false;
  const customer = await getCurrentCustomer();

  // Opened without a link: you need to be signed in to see where we sent it.
  if (!token && !customer) redirect(`/login?next=${encodeURIComponent(`/verify-email?next=${next}`)}`);
  if (!token && customer?.emailVerifiedAt) redirect(next);

  const confirmed = verified || Boolean(customer?.emailVerifiedAt);

  return (
    <main className="page theme-light">
      <div className={`container ${styles.wrap}`}>
        <section className={styles.panel} aria-labelledby="verify-title">
          {confirmed ? (
            <>
              <span className={styles.success} aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 16 16"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <header>
                <h1 id="verify-title">Email confirmed</h1>
                <p>{customer ? "You're all set to book seats." : "Sign in to start booking."}</p>
              </header>
              <Link href={customer ? next : `/login?next=${encodeURIComponent(next)}`} className="btn btn-primary btn-block">{customer ? "Continue" : "Sign in"}</Link>
            </>
          ) : token ? (
            <>
              <header>
                <h1 id="verify-title">This link has expired</h1>
                <p>Confirmation links work once and last 24 hours.{customer ? " Send yourself a new one below." : " Sign in to get a new one."}</p>
              </header>
              {customer ? <ResendVerificationButton next={next} /> : <Link href={`/login?next=${encodeURIComponent(`/verify-email?next=${next}`)}`} className="btn btn-primary btn-block">Sign in</Link>}
            </>
          ) : (
            <>
              <header>
                <h1 id="verify-title">Check your inbox</h1>
                <p>We sent a confirmation link to <strong>{customer!.email}</strong>. Open it to start booking. The link lasts 24 hours.</p>
              </header>
              <ResendVerificationButton next={next} />
              {process.env.NODE_ENV !== "production" && (
                <p className={styles.devHint}>Running locally? Emails arrive in Mailpit at <a className="link" href="http://localhost:8025" target="_blank" rel="noreferrer">localhost:8025</a>.</p>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
