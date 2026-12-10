"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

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
  const id = useId();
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
        <label htmlFor={`${id}-email`}>Email</label>
        <input id={`${id}-email`} name="email" type="email" autoComplete="email" required maxLength={254} />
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
  const id = useId();
  const router = useRouter();
  const [state, setState] = useState<{ busy: boolean; error?: string; mismatch?: boolean }>({ busy: false });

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
        // The link is used up now, so don't re-render it: go to the stable "done" page (and refresh the header's session).
        router.replace("/reset-password?done=1");
        router.refresh();
      } else {
        setState({ busy: false, error: body.error ?? SERVER_ERROR });
      }
    } catch {
      setState({ busy: false, error: NETWORK_ERROR });
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.field}>
        <label htmlFor={`${id}-password`}>New password</label>
        <input id={`${id}-password`} name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} aria-describedby={`${id}-hint`} />
        <span id={`${id}-hint`} className={styles.hint}>At least 8 characters.</span>
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-confirm`}>Confirm new password</label>
        <input
          id={`${id}-confirm`}
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          maxLength={200}
          aria-invalid={Boolean(state.mismatch)}
          aria-describedby={state.mismatch ? `${id}-error` : undefined}
          onChange={() => state.mismatch && setState({ busy: false })}
        />
        {state.mismatch && <span id={`${id}-error`} className={styles.fieldError} role="alert">The passwords don&apos;t match.</span>}
      </div>
      {state.error && <p className="alert alert-danger" role="alert">{state.error} <Link href="/forgot-password">Request a new link</Link></p>}
      <button type="submit" className="btn btn-primary btn-block" disabled={state.busy} aria-busy={state.busy}>
        {state.busy ? "Saving…" : "Set new password"}
      </button>
    </form>
  );
}
