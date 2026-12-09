"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import styles from "./page.module.css";

type Reservation = { bookingReference: string; expiresAt: string; total: string; seats: { label: string }[] };
type State =
  | { status: "idle" | "submitting" }
  | { status: "error"; message: string; seatsTaken: boolean }
  | { status: "held"; reservation: Reservation };

const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

export function CheckoutForm({ performanceId, performanceSeatIds }: { performanceId: string; performanceSeatIds: string[] }) {
  // One key per checkout: a double-click or retry returns the same reservation instead of creating a second.
  const [idempotencyKey] = useState(() => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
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
      if (response.ok) setState({ status: "held", reservation: body.data });
      else setState({ status: "error", message: body.issues?.[0]?.message ?? body.error, seatsTaken: response.status === 409 });
    } catch {
      setState({ status: "error", message: "We couldn't reach the booking service. Please try again.", seatsTaken: false });
    }
  }

  if (state.status === "held") {
    const { reservation } = state;
    return (
      <div className={styles.success} role="status">
        <p>Seats held</p>
        <h3>Booking reference {reservation.bookingReference}</h3>
        <span>
          {reservation.seats.map((seat) => seat.label).join(", ")} · {currency.format(Number(reservation.total))}. Your seats are held until{" "}
          {new Date(reservation.expiresAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}. Payment is the next step.
        </span>
      </div>
    );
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
      <small>We&apos;ll hold your seats for 10 minutes while you pay.</small>
    </form>
  );
}
