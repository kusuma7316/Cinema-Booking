import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { getCurrentCustomer } from "@/lib/auth";
import { getReservationDetails, holdRemainingMs, HOLD_MINUTES } from "@/lib/reservations";
import { CheckoutSteps, OrderSummary, summaryFromReservation, totalOf } from "../../booking-summary";
import styles from "../../reservations.module.css";
import { PaymentPanel } from "./payment-panel";

export const instant = false;
export const metadata: Metadata = { title: "Payment" };

export default async function PaymentPage({ params }: { params: Promise<{ reservationId: string }> }) {
  const { reservationId } = await params;
  const customer = await getCurrentCustomer();
  if (!customer) redirect(`/login?next=${encodeURIComponent(`/reservations/payment/${reservationId}`)}`);
  if (!customer.emailVerifiedAt) redirect(`/verify-email?next=${encodeURIComponent(`/reservations/payment/${reservationId}`)}`);
  const found = await getReservationDetails(reservationId);
  // Another customer's booking is indistinguishable from a missing one.
  const reservation = found?.customerId === customer.id ? found : null;
  if (!reservation) notFound();
  if (reservation.status === "CONFIRMED") redirect(`/reservations/confirmation/${reservation.id}`);

  const remainingMs = holdRemainingMs(reservation);
  const seatsLink = `/performances/${reservation.performanceId}`;

  return (
    <main className="page theme-light">
      <div className="container">
        <CheckoutSteps current={1} />
        <div className={styles.layout}>
          <div className={styles.main}>
            <h1>Payment</h1>
            {remainingMs > 0 ? (
              <>
                <p className={styles.lead}>Your seats are reserved while you pay. Complete payment before the timer runs out.</p>
                <section className={styles.panel} aria-label="Payment">
                  <PaymentPanel reservationId={reservation.id} remainingMs={remainingMs} holdMs={HOLD_MINUTES * 60_000} total={totalOf(reservation)} seatsLink={seatsLink} />
                </section>
              </>
            ) : (
              <section className={styles.panel}>
                <p className="alert alert-danger" role="alert">Your 10-minute seat hold has ended and the seats have been released. No payment was taken.</p>
                <Link href={seatsLink} className="btn btn-primary" style={{ justifySelf: "start" }}>Choose seats again</Link>
              </section>
            )}
          </div>
          <OrderSummary {...summaryFromReservation(reservation)} />
        </div>
      </div>
    </main>
  );
}
