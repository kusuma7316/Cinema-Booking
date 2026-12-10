"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import styles from "./auth.module.css";

const SERVER_ERROR = "Something went wrong on our side. Please try again in a moment.";
const NETWORK_ERROR = "We couldn't reach the server. Check your connection and try again.";

async function postJson(path: string, body: unknown) {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: response.ok, body: await response.json().catch(() => ({})) };
}

export function ResendVerificationButton({ next }: { next: string }) {
  const [state, setState] = useState<{ busy: boolean; message?: string; error?: string }>({ busy: false });
  return (
    <div className={styles.form}>
      {state.message && <p className="alert alert-info" role="status">{state.message}</p>}
      {state.error && <p className="alert alert-danger" role="alert">{state.error}</p>}
      <button
        type="button"
        className="btn btn-secondary btn-block"
        disabled={state.busy}
        aria-busy={state.busy}
        onClick={async () => {
          setState({ busy: true });
          try {
            const { ok, body } = await postJson("/api/auth/resend-verification", { next });
            setState(ok ? { busy: false, message: body.data?.alreadyVerified ? "Your email is already confirmed." : "We've sent a new link. It can take a minute to arrive." } : { busy: false, error: body.error ?? SERVER_ERROR });
          } catch {
            setState({ busy: false, error: NETWORK_ERROR });
          }
        }}
      >
        {state.busy ? "Sending…" : "Send a new link"}
      </button>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [state, setState] = useState<{ busy: boolean; sent?: string; error?: string }>({ busy: false });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState({ busy: true });
    try {
      const { ok, body } = await postJson("/api/auth/forgot-password", { email: new FormData(event.currentTarget).get("email") });
      setState(ok ? { busy: false, sent: body.data.message } : { busy: false, error: body.error ?? SERVER_ERROR });
    } catch {
      setState({ busy: false, error: NETWORK_ERROR });
    }
  }

  if (state.sent) {
    return (
      <div className={styles.form}>
        <p className="alert alert-info" role="status">{state.sent} The link works for 1 hour.</p>
        <Link href="/login" className="btn btn-secondary btn-block">Back to sign in</Link>
      </div>
    );
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.field}>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} />
      </div>
      {state.error && <p className="alert alert-danger" role="alert">{state.error}</p>}
      <button type="submit" className="btn btn-primary btn-block" disabled={state.busy} aria-busy={state.busy}>
        {state.busy ? "Sending…" : "Send reset link"}
      </button>
      <p className={styles.switch}><Link href="/login" className="link">Back to sign in</Link></p>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy: boolean; error?: string; mismatch?: boolean; done?: boolean }>({ busy: false });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirmPassword")) {
      setState({ busy: false, mismatch: true });
      return;
    }
    setState({ busy: true });
    try {
      const { ok, body } = await postJson("/api/auth/reset-password", { token, password: form.get("password") });
      if (ok) {
        setState({ busy: false, done: true });
        router.refresh(); // header now shows the fresh session
      } else {
        setState({ busy: false, error: body.error ?? SERVER_ERROR });
      }
    } catch {
      setState({ busy: false, error: NETWORK_ERROR });
    }
  }

  if (state.done) {
    return (
      <div className={styles.form}>
        <p className="alert alert-info" role="status">Your password has been changed and you&apos;re signed in. Any other devices have been signed out.</p>
        <Link href="/productions" className="btn btn-primary btn-block">Continue</Link>
      </div>
    );
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.field}>
        <label htmlFor="password">New password</label>
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} aria-describedby="password-hint" />
        <span id="password-hint" className={styles.hint}>At least 8 characters.</span>
      </div>
      <div className={styles.field}>
        <label htmlFor="confirmPassword">Confirm new password</label>
        <input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          maxLength={200}
          aria-invalid={Boolean(state.mismatch)}
          aria-describedby={state.mismatch ? "confirm-error" : undefined}
          onChange={() => state.mismatch && setState({ busy: false })}
        />
        {state.mismatch && <span id="confirm-error" className={styles.fieldError} role="alert">The passwords don&apos;t match.</span>}
      </div>
      {state.error && <p className="alert alert-danger" role="alert">{state.error} <Link href="/forgot-password">Request a new link</Link></p>}
      <button type="submit" className="btn btn-primary btn-block" disabled={state.busy} aria-busy={state.busy}>
        {state.busy ? "Saving…" : "Set new password"}
      </button>
    </form>
  );
}
