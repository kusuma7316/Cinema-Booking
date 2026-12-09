"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import styles from "../reservations.module.css";

type State =
  | { status: "idle" | "submitting" }
  | { status: "mismatch" }
  | { status: "error"; message: string; seatsTaken: boolean };

export function CheckoutForm({ performanceId, performanceSeatIds }: { performanceId: string; performanceSeatIds: string[] }) {
  // One key per checkout: a double-click or retry returns the same reservation instead of creating a second.
  const [idempotencyKey] = useState(() => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "idle" });
  const submitting = state.status === "submitting";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    if (email.toLowerCase() !== String(form.get("confirmEmail")).trim().toLowerCase()) {
      setState({ status: "mismatch" });
      return;
    }

    setState({ status: "submitting" });
    try {
      const response = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ performanceId, performanceSeatIds, customer: { displayName: form.get("displayName"), email }, idempotencyKey }),
      });
      const body = await response.json();
      if (response.ok) router.push(`/reservations/payment/${body.data.id}`);
      else setState({ status: "error", message: body.issues?.[0]?.message ?? body.error, seatsTaken: response.status === 409 });
    } catch {
      setState({ status: "error", message: "We couldn't reach the booking service. Check your connection and try again.", seatsTaken: false });
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.field}>
        <label htmlFor="displayName">Full name</label>
        <input id="displayName" name="displayName" autoComplete="name" required maxLength={100} />
      </div>
      <div className={styles.field}>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} aria-describedby="email-hint" />
        <span id="email-hint" className={styles.hint}>Your ticket and booking reference are linked to this address.</span>
      </div>
      <div className={styles.field}>
        <label htmlFor="confirmEmail">Confirm email</label>
        <input
          id="confirmEmail"
          name="confirmEmail"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          aria-invalid={state.status === "mismatch"}
          aria-describedby={state.status === "mismatch" ? "confirm-error" : undefined}
          onChange={() => state.status === "mismatch" && setState({ status: "idle" })}
        />
        {state.status === "mismatch" && <span id="confirm-error" className={styles.fieldError} role="alert">The email addresses don&apos;t match.</span>}
      </div>
      {state.status === "error" && (
        <p className="alert alert-danger" role="alert">
          {state.message} {state.seatsTaken && <Link href={`/performances/${performanceId}`}>Choose different seats</Link>}
        </p>
      )}
      <button type="submit" className="btn btn-primary btn-block" disabled={submitting} aria-busy={submitting}>
        {submitting ? "Holding your seats…" : "Continue to payment"}
      </button>
      <p className={styles.fine}>Your seats are held for 10 minutes once you continue.</p>
    </form>
  );
}
