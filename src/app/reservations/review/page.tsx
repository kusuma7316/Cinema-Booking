import type { Metadata } from "next";
import Link from "next/link";

import { db } from "@/lib/db";
import { releaseExpiredHolds } from "@/lib/reservations";
import { CheckoutSteps, OrderSummary } from "../booking-summary";
import styles from "../reservations.module.css";
import { CheckoutForm } from "./checkout-form";

export const instant = false;
export const metadata: Metadata = { title: "Your details" };

export default async function ReservationReviewPage({ searchParams }: { searchParams: Promise<{ performanceId?: string; seats?: string }> }) {
  const { performanceId, seats } = await searchParams;
  if (performanceId) await releaseExpiredHolds(db, performanceId).catch(() => undefined); // invalid id → empty state below
  const selectedIds = [...new Set(seats?.split(",").filter(Boolean) ?? [])];
  const performance = performanceId
    ? await db.performance
        .findUnique({ where: { id: performanceId }, include: { production: true, auditorium: { include: { venue: true } }, performanceSeats: { where: { id: { in: selectedIds } }, include: { seat: true } } } })
        .catch(() => null)
    : null;

  const label = (item: { seat: { rowLabel: string; seatNumber: number } }) => `${item.seat.rowLabel}${item.seat.seatNumber}`;
  const available = performance?.performanceSeats.filter((item) => item.status === "AVAILABLE") ?? [];
  const taken = performance?.performanceSeats.filter((item) => item.status !== "AVAILABLE").map(label) ?? [];
  const seatsHref = performance ? `/performances/${performance.id}` : "/productions";

  return (
    <main className="page theme-light">
      <div className="container">
        <Link href={seatsHref} className={styles.back}>← Change seats</Link>
        <CheckoutSteps current={1} />

        {performance && available.length > 0 ? (
          <div className={styles.layout}>
            <div className={styles.main}>
              <h1>Your details</h1>
              <p className={styles.lead}>No account needed. We&apos;ll use your email to identify your booking.</p>
              {taken.length > 0 && (
                <p className="alert alert-danger" role="alert">
                  {taken.join(", ")} {taken.length === 1 ? "was" : "were"} taken by someone else and removed from your order. <Link href={seatsHref}>Choose again</Link>
                </p>
              )}
              <section className={styles.panel} aria-label="Contact details">
                <CheckoutForm performanceId={performance.id} performanceSeatIds={available.map((item) => item.id)} />
              </section>
            </div>
            <OrderSummary
              title={performance.production.title}
              venue={`${performance.auditorium.venue.name}, ${performance.auditorium.name}`}
              startsAt={performance.startsAt}
              seats={available.map((item) => ({ id: item.id, label: label(item), seatType: item.seat.seatType, unitPrice: item.unitPrice.toString() }))}
            />
          </div>
        ) : (
          <section className={styles.panel} style={{ maxWidth: 560 }}>
            <h1>No seats to book</h1>
            <p className={styles.lead}>
              {taken.length ? `${taken.join(", ")} ${taken.length === 1 ? "is" : "are"} no longer available.` : "Your selection is empty or has expired."} Choose seats on the seat map to continue.
            </p>
            <Link href={seatsHref} className="btn btn-primary" style={{ justifySelf: "start" }}>Back to seat map</Link>
          </section>
        )}
      </div>
    </main>
  );
}
