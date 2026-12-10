import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentCustomer } from "@/lib/auth";
import { formatDate, formatPrice, formatTime, toPence } from "@/lib/format";
import { BOOKING_CATEGORIES, bookingCategory, listCustomerReservations, type BookingCategory } from "@/lib/reservations";
import styles from "./page.module.css";

export const instant = false;
export const metadata: Metadata = { title: "My bookings" };

type Props = { searchParams: Promise<{ status?: string; q?: string }> };

export default async function AccountPage({ searchParams }: Props) {
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/login?next=/account");
  if (!customer.emailVerifiedAt) redirect("/verify-email?next=/account");

  const { status, q } = await searchParams;
  const active = BOOKING_CATEGORIES.some((c) => c.key === status) ? (status as BookingCategory) : "all";
  const query = q?.trim().toUpperCase() ?? "";

  const all = (await listCustomerReservations(customer.id)).map((reservation) => ({ reservation, category: bookingCategory(reservation) }));
  const counts = Object.fromEntries(BOOKING_CATEGORIES.map((c) => [c.key, all.filter((item) => item.category === c.key).length]));
  const shown = all.filter((item) => (active === "all" || item.category === active) && (!query || item.reservation.bookingReference.includes(query)));
  const href = (key: string) => `/account?${new URLSearchParams({ ...(key !== "all" && { status: key }), ...(query && { q: query }) })}`;

  return (
    <main className="page theme-light">
      <div className="container">
        <header className={styles.heading}>
          <h1>My bookings</h1>
          <p className="muted">{customer.displayName} · {customer.email}</p>
        </header>

        <div className={styles.toolbar}>
          <nav aria-label="Filter bookings">
            <ul className={styles.tabs}>
              {[{ key: "all", label: "All" }, ...BOOKING_CATEGORIES].map((tab) => (
                <li key={tab.key}>
                  <Link href={href(tab.key)} aria-current={active === tab.key ? "page" : undefined} className={styles.tab}>
                    {tab.label} <span className="num">{tab.key === "all" ? all.length : counts[tab.key]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <form className={styles.search} role="search" action="/account">
            {active !== "all" && <input type="hidden" name="status" value={active} />}
            <label>
              <span className="visually-hidden">Booking reference</span>
              <input name="q" type="search" placeholder="Search by reference, e.g. KB-1A2B3C4D" defaultValue={q ?? ""} maxLength={20} />
            </label>
            <button type="submit" className="btn btn-secondary">Search</button>
          </form>
        </div>

        {shown.length === 0 ? (
          <section className={styles.empty}>
            <h2>{all.length === 0 ? "No bookings yet" : "No bookings match"}</h2>
            <p className="muted">{all.length === 0 ? "When you book seats, your tickets will appear here." : "Try another filter or clear the search."}</p>
            {all.length === 0 ? <Link href="/productions" className="btn btn-primary">See what&apos;s on</Link> : <Link href="/account" className="btn btn-secondary">Show all bookings</Link>}
          </section>
        ) : (
          <ul className={styles.list}>
            {shown.map(({ reservation, category }) => {
              const seats = reservation.seats
                .map(({ performanceSeat: { seat } }) => `${seat.rowLabel}${seat.seatNumber}`)
                .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
                .join(", ");
              const total = reservation.seats.reduce((sum, item) => sum + toPence(item.unitPrice), 0) / 100;
              return (
                <li key={reservation.id} className={styles.item}>
                  <div className={styles.info}>
                    <span className={styles.badge} data-category={category}>{BOOKING_CATEGORIES.find((c) => c.key === category)!.label}</span>
                    <h2><Link href={`/account/bookings/${reservation.id}`} className={styles.title}>{reservation.performance.production.title}</Link></h2>
                    <p className="muted">
                      {formatDate(reservation.performance.startsAt)} · <span className="num">{formatTime(reservation.performance.startsAt)}</span> · {reservation.performance.auditorium.name}
                    </p>
                    <p>Seats {seats} · {formatPrice(total)} · <span className="mono">{reservation.bookingReference}</span></p>
                  </div>
                  <Link href={`/account/bookings/${reservation.id}`} className={`btn ${category === "pending" ? "btn-primary" : "btn-secondary"}`}>
                    {category === "pending" ? "Complete payment" : "View booking"}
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
