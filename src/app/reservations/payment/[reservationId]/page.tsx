import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { getReservationDetails, holdRemainingMs } from "@/lib/reservations";
import { BookingSummary } from "../../booking-summary";
import styles from "../../reservations.module.css";
import { PaymentPanel } from "./payment-panel";

export const instant = false;

export default async function PaymentPage({ params }: { params: Promise<{ reservationId: string }> }) {
  const { reservationId } = await params;
  const reservation = await getReservationDetails(reservationId);
  if (!reservation) notFound();
  if (reservation.status === "CONFIRMED") redirect(`/reservations/confirmation/${reservation.id}`);

  const remainingMs = holdRemainingMs(reservation);
  const seatsLink = `/performances/${reservation.performanceId}`;

  return (
    <main className={styles.page}>
      <header className={styles.header}><Link href={seatsLink}>← Back to seats</Link><span>Cinema Booking</span></header>
      <section className={styles.content}>
        <p>Mock checkout</p>
        <h1>Payment.</h1>
        <div className={styles.card}>
          <BookingSummary reservation={reservation} />
          {remainingMs > 0 ? (
            <PaymentPanel reservationId={reservation.id} remainingMs={remainingMs} seatsLink={seatsLink} />
          ) : (
            <p className={styles.error} role="alert">Your seat hold has expired and the seats have been released. <Link href={seatsLink}>Choose seats again</Link></p>
          )}
        </div>
      </section>
    </main>
  );
}
