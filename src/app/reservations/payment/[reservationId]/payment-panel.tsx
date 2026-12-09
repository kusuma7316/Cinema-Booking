"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import styles from "../../reservations.module.css";

const formatRemaining = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

export function PaymentPanel({ reservationId, remainingMs, seatsLink }: { reservationId: string; remainingMs: number; seatsLink: string }) {
  const router = useRouter();
  const [left, setLeft] = useState(remainingMs);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Counts down from the server's expiry time; the server re-checks expiry on every payment anyway.
  useEffect(() => {
    const end = Date.now() + remainingMs;
    const timer = setInterval(() => setLeft(Math.max(0, end - Date.now())), 1000);
    return () => clearInterval(timer);
  }, [remainingMs]);

  async function pay(outcome: "SUCCESS" | "FAILURE") {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // A fresh key per attempt: a retry after a decline is a new attempt, a double-click is not (the buttons are disabled).
        body: JSON.stringify({ reservationId, outcome, idempotencyKey: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}` }),
      });
      const body = await response.json();
      if (response.ok && body.data.paymentStatus === "SUCCEEDED") {
        router.push(`/reservations/confirmation/${reservationId}`);
        return;
      }
      setMessage(response.ok ? "Payment declined (simulated). Your seats are still held, so you can try again." : body.error);
      if (!response.ok) router.refresh(); // shows the confirmed or expired state if that's why it was refused
    } catch {
      setMessage("We couldn't reach the payment service. Please try again.");
    }
    setBusy(false);
  }

  const expired = left <= 0;

  return (
    <div className={styles.form}>
      <div className={styles.countdown} aria-live="off">
        <span>Seats held for</span>
        <strong>{formatRemaining(left)}</strong>
      </div>
      {message && <p className={styles.error} role="alert">{message}</p>}
      {expired ? (
        <p className={styles.error} role="alert">Your seat hold has expired. <Link href={seatsLink}>Choose seats again</Link></p>
      ) : (
        <div className={styles.actions}>
          <button type="button" disabled={busy} onClick={() => pay("SUCCESS")}>Simulate successful payment</button>
          <button type="button" disabled={busy} onClick={() => pay("FAILURE")} className={styles.secondary}>Simulate failed payment</button>
        </div>
      )}
      <small>This is a mock payment. No card details are collected.</small>
    </div>
  );
}
