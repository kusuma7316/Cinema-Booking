import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { getCurrentCustomer } from "@/lib/auth";
import { formatDate, formatPrice, formatTime } from "@/lib/format";
import { BOOKING_CATEGORIES, bookingCategory, canCancelOnline, CANCELLATION_CUTOFF_HOURS, getReservationDetails } from "@/lib/reservations";
import { OrderSummary, summaryFromReservation, totalOf } from "../../../reservations/booking-summary";
import listStyles from "../../page.module.css";
import styles from "./page.module.css";
import { CancelBooking } from "./cancel-booking";

export const instant = false;
export const metadata: Metadata = { title: "Booking details" };

const PAYMENT_STATUS: Record<string, string> = { PENDING: "Awaiting payment", SUCCEEDED: "Paid", FAILED: "Declined", REFUNDED: "Refunded" };
const stamp = (date: Date) => `${formatDate(date, "short")}, ${formatTime(date)}`;

export default async function BookingDetailsPage({ params }: { params: Promise<{ reservationId: string }> }) {
  const { reservationId } = await params;
  const path = `/account/bookings/${reservationId}`;
  const customer = await getCurrentCustomer();
  if (!customer) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (!customer.emailVerifiedAt) redirect(`/verify-email?next=${encodeURIComponent(path)}`);
  const found = await getReservationDetails(reservationId);
  const reservation = found?.customerId === customer.id ? found : null; // someone else's booking looks missing
  if (!reservation) notFound();

  const category = bookingCategory(reservation);
  const refund = reservation.payments.find((payment) => payment.status === "REFUNDED");
  const cancellable = canCancelOnline(reservation) && (category === "upcoming" || category === "pending");

  return (
    <main className="page theme-light">
      <div className="container">
        <nav aria-label="Breadcrumb">
          <ol className="crumbs">
            <li><Link href="/account">My bookings</Link></li>
            <li aria-current="page" className="mono">{reservation.bookingReference}</li>
          </ol>
        </nav>
        <div className={styles.layout}>
          <div className={styles.main}>
            <header className={styles.header}>
              <span className={listStyles.badge} data-category={category}>{BOOKING_CATEGORIES.find((c) => c.key === category)!.label}</span>
              <h1>{reservation.performance.production.title}</h1>
              <p className="muted">
                {formatDate(reservation.performance.startsAt)} · <span className="num">{formatTime(reservation.performance.startsAt)}</span> · {reservation.performance.auditorium.venue.name}, {reservation.performance.auditorium.name}
              </p>
            </header>

            {category === "cancelled" && (
              <section className={styles.notice} data-tone="cancelled">
                <h2>Booking cancelled</h2>
                <p>
                  Cancelled {reservation.cancelledAt ? stamp(reservation.cancelledAt) : ""}. The seats have been released and the ticket is no longer valid.
                  {refund && <> A refund of <strong>{formatPrice(refund.amount)}</strong> was issued to your original payment method (reference <span className="mono">{refund.refundReference}</span>).</>}
                </p>
              </section>
            )}
            {category === "expired" && (
              <section className={styles.notice}>
                <h2>Seat hold expired</h2>
                <p>Payment wasn&apos;t completed within 10 minutes, so the seats were released. No money was taken.</p>
              </section>
            )}

            <section className={styles.panel} aria-labelledby="actions-title">
              <h2 id="actions-title">Manage booking</h2>
              <div className={styles.actions}>
                {category === "upcoming" && (
                  <>
                    <Link href={`/reservations/confirmation/${reservation.id}`} className="btn btn-primary">View ticket</Link>
                    <a href={`/api/reservations/${reservation.id}/ticket`} className="btn btn-secondary" download>Download PDF ticket</a>
                  </>
                )}
                {category === "pending" && <Link href={`/reservations/payment/${reservation.id}`} className="btn btn-primary">Complete payment</Link>}
                {(category === "past" || category === "cancelled" || category === "expired") && <Link href="/productions" className="btn btn-secondary">Book another show</Link>}
              </div>
              {cancellable ? (
                <CancelBooking reservationId={reservation.id} paid={category === "upcoming"} amount={totalOf(reservation)} cutoffHours={CANCELLATION_CUTOFF_HOURS} />
              ) : category === "upcoming" ? (
                <p className="muted">Online cancellation closes {CANCELLATION_CUTOFF_HOURS} hours before the performance. Please contact the box office.</p>
              ) : null}
            </section>

            <section className={styles.panel} aria-labelledby="payments-title">
              <h2 id="payments-title">Payments</h2>
              {reservation.payments.length === 0 ? (
                <p className="muted">No payments for this booking.</p>
              ) : (
                <table className={styles.table}>
                  <thead><tr><th scope="col">Reference</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col" className={styles.amount}>Amount</th></tr></thead>
                  <tbody>
                    {reservation.payments.map((payment) => (
                      <tr key={payment.id}>
                        <td className="mono">{payment.reference}</td>
                        <td>{stamp(payment.updatedAt)}</td>
                        <td>
                          <span className={styles.paymentStatus} data-status={payment.status}>{PAYMENT_STATUS[payment.status] ?? payment.status}</span>
                          {payment.refundReference && <div className="muted"><span className="mono">{payment.refundReference}</span>{payment.refundedAt && ` · ${stamp(payment.refundedAt)}`}</div>}
                        </td>
                        <td className={`${styles.amount} num`}>{payment.status === "REFUNDED" ? `−${formatPrice(payment.amount)}` : formatPrice(payment.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="muted">Booked {stamp(reservation.createdAt)}.</p>
            </section>
          </div>
          <OrderSummary {...summaryFromReservation(reservation)} />
        </div>
      </div>
    </main>
  );
}
