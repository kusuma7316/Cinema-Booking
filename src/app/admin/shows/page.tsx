import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { createShow, deleteShow } from "../actions";
import { AdminFrame, type AdminSearchParams } from "../ui";
import styles from "../admin.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Shows · Admin" };

export default async function ShowsPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdmin();
  await connection();
  const [shows, movies, venues] = await Promise.all([
    db.performance.findMany({
      where: { endsAt: { gt: new Date() } },
      orderBy: { startsAt: "asc" },
      include: {
        production: { select: { title: true } },
        auditorium: { select: { name: true, venue: { select: { name: true } } } },
        _count: { select: { reservations: true, performanceSeats: { where: { status: "BOOKED" } } } },
      },
    }),
    db.production.findMany({ orderBy: { title: "asc" }, select: { id: true, title: true, active: true } }),
    db.venue.findMany({ orderBy: { name: "asc" }, select: { name: true, auditoriums: { orderBy: { name: "asc" }, select: { id: true, name: true, capacity: true } } } }),
  ]);
  const screens = venues.flatMap((venue) => venue.auditoriums.map((screen) => ({ ...screen, venue: venue.name })));

  return (
    <AdminFrame title="Shows" current="/admin/shows" searchParams={searchParams}>
      <section className={styles.card} aria-labelledby="show-list">
        <header>
          <h2 id="show-list">Upcoming shows</h2>
          <p>Times are UK time. A show that has bookings can&apos;t be deleted.</p>
        </header>
        {shows.length === 0 ? (
          <p className={styles.empty}>No upcoming shows. Add one below.</p>
        ) : (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead><tr><th>When</th><th>Title</th><th>Where</th><th>Sold</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>
                {shows.map((show) => (
                  <tr key={show.id}>
                    <td>{formatDate(show.startsAt, "short")} <strong className="num">{formatTime(show.startsAt)}</strong></td>
                    <td>{show.production.title}{show.status !== "SCHEDULED" && <span className="badge">{show.status.toLowerCase()}</span>}</td>
                    <td>{show.auditorium.venue.name} · {show.auditorium.name}</td>
                    <td className="num">{show._count.performanceSeats}</td>
                    <td>
                      <div className={styles.actions}>
                        <Link href={`/performances/${show.id}`} className="btn btn-secondary">View</Link>
                        <form action={deleteShow}>
                          <input type="hidden" name="id" value={show.id} />
                          <button className={`btn btn-secondary ${styles.danger}`} disabled={show._count.reservations > 0} title={show._count.reservations ? "This show has bookings" : undefined}>Delete</button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={styles.card} aria-labelledby="add-show">
        <header>
          <h2 id="add-show">Add a show</h2>
          <p>Prices are per seat. Every seat in the chosen screen goes on sale at the price for its category.</p>
        </header>
        {movies.length === 0 || screens.length === 0 ? (
          <p className={styles.empty}>
            First add {movies.length === 0 && <Link href="/admin/movies" className="link">a movie</Link>}
            {movies.length === 0 && screens.length === 0 && " and "}
            {screens.length === 0 && <Link href="/admin/theaters" className="link">a theater with a screen</Link>}.
          </p>
        ) : (
          <form action={createShow} className={styles.form}>
            <label className={styles.field}>Title
              <select name="productionId" aria-label="Title" required>
                {movies.map((movie) => <option key={movie.id} value={movie.id}>{movie.title}{movie.active ? "" : " (hidden)"}</option>)}
              </select>
            </label>
            <label className={styles.field}>Screen
              <select name="auditoriumId" aria-label="Screen" required>
                {screens.map((screen) => <option key={screen.id} value={screen.id}>{screen.venue} · {screen.name} ({screen.capacity} seats)</option>)}
              </select>
            </label>
            <label className={styles.field}>Date and time (UK)<input name="startsAt" type="datetime-local" required /></label>
            <label className={styles.field}>Standard price (£)<input name="standardPrice" type="number" required min={0} max={1000} step="0.01" defaultValue="10.00" /></label>
            <label className={styles.field}>Premium price (£)<input name="premiumPrice" type="number" required min={0} max={1000} step="0.01" defaultValue="15.00" /></label>
            <label className={styles.field}>VIP price (£)<input name="vipPrice" type="number" required min={0} max={1000} step="0.01" defaultValue="20.00" /></label>
            <button className="btn btn-primary">Add show</button>
          </form>
        )}
      </section>
    </AdminFrame>
  );
}
