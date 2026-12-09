import type { ReactNode } from "react";

import { formatDate, formatPrice, formatTime, seatTypeName, toPence } from "@/lib/format";
import type { ReservationDetails } from "@/lib/reservations";
import styles from "./reservations.module.css";

type SummarySeat = { id: string; label: string; seatType: string; unitPrice: string };
type SummaryProps = { title: string; venue: string; startsAt: Date; seats: SummarySeat[]; details?: [string, ReactNode][] };

const STEPS = ["Seats", "Details", "Payment", "Confirmed"];

const Check = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

export function CheckoutSteps({ current }: { current: number }) {
  return (
    <ol className={styles.steps} aria-label="Booking progress">
      {STEPS.map((step, index) => {
        const done = index < current || (index === current && index === STEPS.length - 1);
        return (
          <li key={step} data-state={done ? "done" : index === current ? "current" : "todo"} aria-current={index === current ? "step" : undefined}>
            <span className={styles.marker}>{done ? <Check /> : index + 1}</span>
            {step}
          </li>
        );
      })}
    </ol>
  );
}

const bySeatOrder = (a: SummarySeat, b: SummarySeat) => a.label.localeCompare(b.label, "en", { numeric: true });

export function OrderSummary({ title, venue, startsAt, seats, details = [] }: SummaryProps) {
  const sorted = [...seats].sort(bySeatOrder);
  const totalPence = sorted.reduce((sum, seat) => sum + toPence(seat.unitPrice), 0);

  return (
    <aside className={styles.summary} aria-labelledby="order-summary-title">
      <h2 id="order-summary-title">Order summary</h2>
      <div className={styles.show}>
        <strong>{title}</strong>
        <time dateTime={startsAt.toISOString()}>{formatDate(startsAt)} · <span className="num">{formatTime(startsAt)}</span></time>
        <span>{venue}</span>
      </div>
      {details.length > 0 && (
        <dl className={styles.details}>
          {details.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      )}
      <ul className={styles.lines} aria-label="Seats">
        {sorted.map((seat) => (
          <li key={seat.id}>
            <span><strong>{seat.label}</strong> <span className="muted">{seatTypeName(seat.seatType)}</span></span>
            <span className="num">{formatPrice(seat.unitPrice)}</span>
          </li>
        ))}
      </ul>
      <div className={styles.total}>
        <span>Total</span>
        <strong className="num">{formatPrice(totalPence / 100)}</strong>
      </div>
    </aside>
  );
}

export const summaryFromReservation = (reservation: ReservationDetails): SummaryProps => ({
  title: reservation.performance.production.title,
  venue: `${reservation.performance.auditorium.venue.name}, ${reservation.performance.auditorium.name}`,
  startsAt: reservation.performance.startsAt,
  seats: reservation.seats.map((item) => ({
    id: item.id,
    label: `${item.performanceSeat.seat.rowLabel}${item.performanceSeat.seat.seatNumber}`,
    seatType: item.performanceSeat.seat.seatType,
    unitPrice: item.unitPrice.toString(),
  })),
  details: [
    ["Booking reference", <span key="ref" className="mono">{reservation.bookingReference}</span>],
    ["Name", reservation.customer.displayName],
  ],
});

export const totalOf = (reservation: ReservationDetails) => reservation.seats.reduce((sum, item) => sum + toPence(item.unitPrice), 0) / 100;
