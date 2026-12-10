import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";

import { formatDate, formatPrice, formatTime } from "@/lib/format";
import { getCurrentCustomer } from "@/lib/auth";
import { getReservationDetails } from "@/lib/reservations";
import { CheckoutSteps, OrderSummary, summaryFromReservation } from "../../booking-summary";
import styles from "../../reservations.module.css";
import { PrintButton } from "./print-button";

export const instant = false;
export const metadata: Metadata = { title: "Your booking" };

export default async function ConfirmationPage({ params }: { params: Promise<{ reservationId: string }> }) {
  const { reservationId } = await params;
  const customer = await getCurrentCustomer();
  if (!customer) redirect(`/login?next=${encodeURIComponent(`/reservations/confirmation/${reservationId}`)}`);
  if (!customer.emailVerifiedAt) redirect(`/verify-email?next=${encodeURIComponent(`/reservations/confirmation/${reservationId}`)}`);
  const found = await getReservationDetails(reservationId);
  // Another customer's booking is indistinguishable from a missing one.
  const reservation = found?.customerId === customer.id ? found : null;
  if (!reservation) notFound();
  if (reservation.status === "PENDING_PAYMENT") redirect(`/reservations/payment/${reservation.id}`);
  if (reservation.status !== "CONFIRMED" || !reservation.ticketCode) notFound();

  const { performance } = reservation;
  const payment = reservation.payments.find((item) => item.status === "SUCCEEDED");
  // The QR holds only the random ticket code: no name, email or booking details.
  const qrSvg = await QRCode.toString(`KUSUMA-TICKET:${reservation.ticketCode}`, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  const seatLabels = reservation.seats
    .map(({ performanceSeat: { seat } }) => `${seat.rowLabel}${seat.seatNumber}`)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .join(", ");

  return (
    <main className="page theme-light">
      <div className="container">
        <CheckoutSteps current={2} />
        <div className={styles.layout}>
          <div className={styles.main}>
            <header className={styles.success}>
              <span className={styles.successIcon} aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 16 16"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <div>
                <h1>Booking confirmed</h1>
                <p>
                  Show this ticket at the door. Booking reference <strong className="mono">{reservation.bookingReference}</strong>
                  {payment && <> · paid {formatPrice(payment.amount)}</>}
                </p>
              </div>
            </header>

            <article className={`${styles.ticket} theme-dark`} aria-label="Digital ticket">
              <div className={styles.ticketInfo}>
                <h2>{performance.production.title}</h2>
                <dl className={styles.ticketFacts}>
                  <div><dt>Date</dt><dd>{formatDate(performance.startsAt)}</dd></div>
                  <div><dt>Time</dt><dd className="num">{formatTime(performance.startsAt)}</dd></div>
                  <div><dt>Venue</dt><dd>{performance.auditorium.venue.name}, {performance.auditorium.name}</dd></div>
                  <div><dt>Seats</dt><dd>{seatLabels}</dd></div>
                  <div><dt>Name</dt><dd>{reservation.customer.displayName}</dd></div>
                  {payment && <div><dt>Payment reference</dt><dd className="mono">{payment.reference}</dd></div>}
                </dl>
              </div>
              <div className={styles.ticketStub}>
                {/* eslint-disable-next-line @next/next/no-img-element -- inline data URI, nothing for next/image to optimise */}
                <img src={`data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`} alt={`Entry QR code for booking ${reservation.bookingReference}`} width={148} height={148} />
                <span className="mono">{reservation.bookingReference}</span>
              </div>
            </article>

            <div className={`${styles.buttons} no-print`}>
              <a href={`/api/reservations/${reservation.id}/ticket`} className="btn btn-primary" download>Download PDF ticket</a>
              <PrintButton />
              <Link href={`/account/bookings/${reservation.id}`} className="btn btn-secondary">Manage booking</Link>
            </div>
          </div>
          <OrderSummary {...summaryFromReservation(reservation)} />
        </div>
      </div>
    </main>
  );
}
