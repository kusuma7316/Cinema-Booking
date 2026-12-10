"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { formatPrice } from "@/lib/format";
import styles from "../../reservations.module.css";

const URGENT_MS = 2 * 60_000;

const formatRemaining = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

type Props = { reservationId: string; remainingMs: number; holdMs: number; total: number; seatsLink: string };

export function PaymentPanel({ reservationId, remainingMs, holdMs, total, seatsLink }: Props) {
  const router = useRouter();
  const [left, setLeft] = useState(remainingMs);
  const [busy, setBusy] = useState<"SUCCESS" | "FAILURE" | "CANCEL" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Counts down from the server's expiry time; the server re-checks expiry on every payment anyway.
  useEffect(() => {
    const end = Date.now() + remainingMs;
    const timer = setInterval(() => setLeft(Math.max(0, end - Date.now())), 1000);
    return () => clearInterval(timer);
  }, [remainingMs]);

  async function pay(outcome: "SUCCESS" | "FAILURE") {
    setBusy(outcome);
    setMessage(null);
    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // A fresh key per attempt: a retry after a decline is a new attempt, a double-click is not (the buttons are disabled).
        body: JSON.stringify({ reservationId, outcome, idempotencyKey: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}` }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body.data.paymentStatus === "SUCCEEDED") {
        router.push(`/reservations/confirmation/${reservationId}`);
        return;
      }
      setMessage(response.ok ? "Your payment was declined (simulated). No money was taken and your seats are still held, so you can try again." : body.error ?? "Something went wrong on our side. Please try again in a moment.");
      if (!response.ok) router.refresh(); // shows the confirmed or expired state if that's why it was refused
    } catch {
      setMessage("We couldn't reach the payment service. Check your connection and try again.");
    }
    setBusy(null);
  }

  async function cancel() {
    setBusy("CANCEL");
    const response = await fetch(`/api/reservations/${reservationId}/cancel`, { method: "POST" }).catch(() => null);
    if (response?.ok) {
      router.push(seatsLink);
      return;
    }
    setMessage(response ? ((await response.json().catch(() => ({}))).error ?? "Something went wrong on our side. Please try again in a moment.") : "We couldn't reach the booking service. Please try again.");
    setBusy(null);
  }

  const expired = left <= 0;
  const urgent = left < URGENT_MS;

  return (
    <>
      <div className={styles.timer} data-urgent={urgent}>
        <div className={styles.timerRow}>
          <span>{expired ? "Seat hold ended" : "Seats held for"}</span>
          <strong className="num" aria-live={urgent ? "polite" : "off"}>{formatRemaining(left)}</strong>
        </div>
        <div className={styles.bar} aria-hidden="true"><span style={{ transform: `scaleX(${Math.min(1, left / holdMs)})` }} /></div>
      </div>

      {message && <p className="alert alert-danger" role="alert">{message}</p>}

      {expired ? (
        <p className="alert alert-danger" role="alert">Your seat hold has ended and the seats have been released. No payment was taken. <Link href={seatsLink}>Choose seats again</Link></p>
      ) : (
        <>
          <p className="alert alert-info">
            <strong>Test mode.</strong> This is a simulated payment: no card details are collected and no money is taken. Choose an outcome to continue.
          </p>
          <div className={styles.actions}>
            <button type="button" className="btn btn-primary" disabled={busy !== null} aria-busy={busy === "SUCCESS"} onClick={() => pay("SUCCESS")}>
              {busy === "SUCCESS" ? "Processing…" : `Pay ${formatPrice(total)}`}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy !== null} aria-busy={busy === "FAILURE"} onClick={() => pay("FAILURE")}>
              {busy === "FAILURE" ? "Processing…" : "Simulate a declined payment"}
            </button>
          </div>
          <button type="button" className={styles.cancel} disabled={busy !== null} onClick={cancel}>
            {busy === "CANCEL" ? "Releasing seats…" : "Cancel and release these seats"}
          </button>
        </>
      )}
    </>
  );
}
