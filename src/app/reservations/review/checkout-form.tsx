"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import styles from "../reservations.module.css";

type State =
  | { status: "idle" | "submitting" }
  | { status: "error"; message: string; seatsTaken: boolean };

export function CheckoutForm({ performanceId, performanceSeatIds }: { performanceId: string; performanceSeatIds: string[] }) {
  // One key per checkout: a double-click or retry returns the same reservation instead of creating a second.
  const [idempotencyKey] = useState(() => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "idle" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    if (email.toLowerCase() !== String(form.get("confirmEmail")).trim().toLowerCase()) {
      setState({ status: "error", message: "The email addresses do not match.", seatsTaken: false });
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
      setState({ status: "error", message: "We couldn't reach the booking service. Please try again.", seatsTaken: false });
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <h3>Your details</h3>
      <label>Full name<input name="displayName" autoComplete="name" required maxLength={100} /></label>
      <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Confirm email<input name="confirmEmail" type="email" autoComplete="email" required maxLength={254} /></label>
      {state.status === "error" && (
        <p className={styles.error} role="alert">
          {state.message} {state.seatsTaken && <Link href={`/performances/${performanceId}`}>Choose different seats</Link>}
        </p>
      )}
      <button type="submit" disabled={state.status === "submitting"}>{state.status === "submitting" ? "Reserving…" : "Confirm reservation"}</button>
      <small>We&apos;ll hold your seats for 10 minutes while you pay on the next screen.</small>
    </form>
  );
}
