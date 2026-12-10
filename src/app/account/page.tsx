import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentCustomer } from "@/lib/auth";
import { formatDate, formatTime } from "@/lib/format";
import { holdRemainingMs, listCustomerReservations } from "@/lib/reservations";
import styles from "./page.module.css";

export const instant = false;
export const metadata: Metadata = { title: "My bookings" };

export default async function AccountPage() {
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/login?next=/account");
  if (!customer.emailVerifiedAt) redirect("/verify-email?next=/account");

  const reservations = (await listCustomerReservations(customer.id)).filter(
    (reservation) => reservation.status === "CONFIRMED" || holdRemainingMs(reservation) > 0,
  );

  return (
    <main className="page theme-light">
      <div className="container">
        <header className={styles.heading}>
          <h1>My bookings</h1>
          <p className="muted">{customer.displayName} · {customer.email}</p>
        </header>

        {reservations.length === 0 ? (
          <section className={styles.empty}>
            <h2>No bookings yet</h2>
            <p className="muted">When you book seats, your tickets will appear here.</p>
            <Link href="/productions" className="btn btn-primary">See what&apos;s on</Link>
          </section>
        ) : (
          <ul className={styles.list}>
            {reservations.map((reservation) => {
              const confirmed = reservation.status === "CONFIRMED";
              const seats = reservation.seats
                .map(({ performanceSeat: { seat } }) => `${seat.rowLabel}${seat.seatNumber}`)
                .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
                .join(", ");
              return (
                <li key={reservation.id} className={styles.item}>
                  <div className={styles.info}>
                    <span className={confirmed ? styles.confirmed : styles.pending}>{confirmed ? "Confirmed" : "Awaiting payment"}</span>
                    <h2>{reservation.performance.production.title}</h2>
                    <p className="muted">
                      {formatDate(reservation.performance.startsAt)} · <span className="num">{formatTime(reservation.performance.startsAt)}</span> · {reservation.performance.auditorium.venue.name}, {reservation.performance.auditorium.name}
                    </p>
                    <p>Seats {seats} · <span className="mono">{reservation.bookingReference}</span></p>
                  </div>
                  <Link href={`/reservations/${confirmed ? "confirmation" : "payment"}/${reservation.id}`} className={`btn ${confirmed ? "btn-secondary" : "btn-primary"}`}>
                    {confirmed ? "View ticket" : "Complete payment"}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
