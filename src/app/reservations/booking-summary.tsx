import type { ReservationDetails } from "@/lib/reservations";
import styles from "./reservations.module.css";

export const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
export const seatTypeNames: Record<string, string> = { STANDARD: "Standard", PREMIUM: "Premium", VIP: "VIP" };

export function BookingSummary({ reservation }: { reservation: ReservationDetails }) {
  const { performance } = reservation;
  const seats = reservation.seats
    .map((item) => ({ id: item.id, seat: item.performanceSeat.seat, unitPrice: item.unitPrice }))
    .sort((a, b) => a.seat.rowLabel.localeCompare(b.seat.rowLabel) || a.seat.seatNumber - b.seat.seatNumber);
  const totalPence = seats.reduce((sum, item) => sum + Math.round(item.unitPrice.toNumber() * 100), 0);

  return (
    <>
      <div>
        <h2>{performance.production.title}</h2>
        <span>{performance.auditorium.venue.name} · {performance.auditorium.name}</span>
        <time dateTime={performance.startsAt.toISOString()}>
          {performance.startsAt.toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" })} at{" "}
          {performance.startsAt.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })}
        </time>
      </div>
      <dl>
        <div><dt>Booking reference</dt><dd>{reservation.bookingReference}</dd></div>
        <div><dt>Name</dt><dd>{reservation.customer.displayName}</dd></div>
      </dl>
      <div className={styles.seatList}>
        <h3>Seats</h3>
        {seats.map((item) => (
          <div key={item.id} className={styles.seatRow}>
            <span>{item.seat.rowLabel}{item.seat.seatNumber} · {seatTypeNames[item.seat.seatType] ?? item.seat.seatType}</span>
            <strong>{currency.format(item.unitPrice.toNumber())}</strong>
          </div>
        ))}
      </div>
      <dl><div><dt>Total</dt><dd className={styles.total}>{currency.format(totalPence / 100)}</dd></div></dl>
    </>
  );
}
