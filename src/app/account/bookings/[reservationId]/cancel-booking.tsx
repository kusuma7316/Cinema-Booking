"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { formatPrice } from "@/lib/format";
import styles from "./page.module.css";

type Props = { reservationId: string; paid: boolean; amount: number; cutoffHours: number };

export function CancelBooking({ reservationId, paid, amount, cutoffHours }: Props) {
  const router = useRouter();
  const titleId = useId();
  const [stage, setStage] = useState<"idle" | "confirm" | "busy">("idle");
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setStage("busy");
    setError(null);
    try {
      const response = await fetch(`/api/reservations/${reservationId}/cancel`, { method: "POST" });
      if (response.ok) {
        router.refresh(); // the page re-renders as cancelled, with the refund details
        return;
      }
      setError((await response.json().catch(() => ({}))).error ?? "Something went wrong on our side. Please try again in a moment.");
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    }
    setStage("confirm");
  }

  if (stage === "idle") {
    return (
      <div className={styles.cancel}>
        <button type="button" className={styles.cancelLink} onClick={() => setStage("confirm")}>{paid ? "Cancel booking and get a refund" : "Cancel and release these seats"}</button>
        {paid && <p className="muted">Free cancellation up to {cutoffHours} hours before the performance.</p>}
      </div>
    );
  }

  return (
    <div className={styles.confirm} role="group" aria-labelledby={titleId}>
      <h3 id={titleId}>{paid ? "Cancel this booking?" : "Release these seats?"}</h3>
      <p>
        {paid
          ? <>Your seats will be released and your ticket will stop working. <strong>{formatPrice(amount)}</strong> will be refunded to your original payment method.</>
          : "Your seats will go back on sale straight away. No payment has been taken."}
      </p>
      {error && <p className="alert alert-danger" role="alert">{error}</p>}
      <div className={styles.confirmButtons}>
        <button type="button" className={`btn ${styles.danger}`} disabled={stage === "busy"} aria-busy={stage === "busy"} onClick={cancel}>
          {stage === "busy" ? "Cancelling…" : paid ? `Cancel and refund ${formatPrice(amount)}` : "Release seats"}
        </button>
        <button type="button" className="btn btn-secondary" disabled={stage === "busy"} onClick={() => setStage("idle")}>Keep booking</button>
      </div>
    </div>
  );
}
