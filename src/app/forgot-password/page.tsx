import type { Metadata } from "next";

import { ForgotPasswordForm } from "../login/email-forms";
import styles from "../login/auth.module.css";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <main className="page theme-light">
      <div className={`container ${styles.wrap}`}>
        <section className={styles.panel} aria-labelledby="forgot-title">
          <header>
            <h1 id="forgot-title">Forgot your password?</h1>
            <p>Enter your account email and we&apos;ll send you a link to choose a new one.</p>
          </header>
          <ForgotPasswordForm />
        </section>
      </div>
    </main>
  );
}
