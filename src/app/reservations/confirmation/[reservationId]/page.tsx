import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";

import { getReservationDetails } from "@/lib/reservations";
import { BookingSummary, currency } from "../../booking-summary";
import styles from "../../reservations.module.css";

export const instant = false;

export default async function ConfirmationPage({ params }: { params: Promise<{ reservationId: string }> }) {
  const { reservationId } = await params;
  const reservation = await getReservationDetails(reservationId);
  if (!reservation) notFound();
  if (reservation.status === "PENDING_PAYMENT") redirect(`/reservations/payment/${reservation.id}`);
  if (reservation.status !== "CONFIRMED" || !reservation.ticketCode) notFound();

  const payment = reservation.payments.find((item) => item.status === "SUCCEEDED");
  // The QR holds only the random ticket code: no name, email or booking details.
  const qrSvg = await QRCode.toString(`KUSUMA-TICKET:${reservation.ticketCode}`, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  const seatLabels = reservation.seats
    .map(({ performanceSeat: { seat } }) => `${seat.rowLabel}${seat.seatNumber}`)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .join(", ");

  return (
    <main className={styles.page}>
      <header className={styles.header}><Link href="/productions">Browse productions</Link><span>Cinema Booking</span></header>
      <section className={styles.content}>
        <p>Booking confirmed</p>
        <h1>You&apos;re going.</h1>
        <div className={styles.card}>
          <div className={styles.success} role="status">
            <p>Payment successful</p>
            <h3>Booking reference {reservation.bookingReference}</h3>
            <span>A confirmation would be sent to {reservation.customer.email}.</span>
          </div>
          <BookingSummary reservation={reservation} />
          {payment && (
            <dl>
              <div><dt>Amount paid</dt><dd>{currency.format(payment.amount.toNumber())}</dd></div>
              <div><dt>Payment reference</dt><dd>{payment.reference}</dd></div>
            </dl>
          )}
          <section className={styles.ticket} aria-label="Digital ticket">
            {/* eslint-disable-next-line @next/next/no-img-element -- inline data URI, nothing for next/image to optimise */}
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`} alt={`Ticket QR code for booking ${reservation.bookingReference}`} width={168} height={168} />
            <div>
              <p>Digital ticket</p>
              <h3>{reservation.performance.production.title}</h3>
              <span>{reservation.customer.displayName}</span>
              <span>{reservation.performance.startsAt.toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" })} · {reservation.performance.startsAt.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })}</span>
              <span>{reservation.performance.auditorium.name} · Seats {seatLabels}</span>
              <span>{reservation.bookingReference}</span>
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}
