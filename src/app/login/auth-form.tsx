"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import styles from "./auth.module.css";

export function AuthForm({ mode, next }: { mode: "login" | "register"; next: string }) {
  const router = useRouter();
  const id = useId(); // unique per form: Next keeps recently visited pages in the DOM, so fixed ids would collide
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const register = mode === "register";
  const otherHref = `${register ? "/login" : "/register"}?next=${encodeURIComponent(next)}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))),
      });
      if (response.ok) {
        router.replace(register ? `/verify-email?next=${encodeURIComponent(next)}` : next);
        router.refresh();
        return;
      }
      // A server error may return an HTML page, not JSON: that is still "our problem", not "your connection".
      setError((await response.json().catch(() => ({}))).error ?? "Something went wrong on our side. Please try again in a moment.");
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <input type="hidden" name="next" value={next} />
      {register && (
        <div className={styles.field}>
          <label htmlFor={`${id}-name`}>Full name</label>
          <input id={`${id}-name`} name="displayName" autoComplete="name" required maxLength={100} />
        </div>
      )}
      <div className={styles.field}>
        <label htmlFor={`${id}-email`}>Email</label>
        <input id={`${id}-email`} name="email" type="email" autoComplete="email" required maxLength={254} />
      </div>
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={`${id}-password`}>Password</label>
          {!register && <Link href="/forgot-password" className="link">Forgot password?</Link>}
        </div>
        <input id={`${id}-password`} name="password" type="password" autoComplete={register ? "new-password" : "current-password"} required minLength={register ? 8 : 1} maxLength={200} aria-describedby={register ? `${id}-hint` : undefined} />
        {register && <span id={`${id}-hint`} className={styles.hint}>At least 8 characters.</span>}
      </div>
      {error && <p className="alert alert-danger" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary btn-block" disabled={busy} aria-busy={busy}>
        {busy ? (register ? "Creating account…" : "Signing in…") : register ? "Create account" : "Sign in"}
      </button>
      <p className={styles.switch}>
        {register ? "Already have an account?" : "New here?"} <Link href={otherHref} className="link">{register ? "Sign in" : "Create an account"}</Link>
      </p>
    </form>
  );
}
