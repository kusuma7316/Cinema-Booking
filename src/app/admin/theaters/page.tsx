import type { Metadata } from "next";

import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { createScreen, createVenue, deleteScreen, deleteVenue } from "../actions";
import { AdminFrame, type AdminSearchParams } from "../ui";
import styles from "../admin.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Theaters · Admin" };

export default async function TheatersPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdmin();
  const venues = await db.venue.findMany({
    orderBy: { name: "asc" },
    include: {
      auditoriums: {
        orderBy: { name: "asc" },
        include: { _count: { select: { performances: true } }, seats: { select: { rowLabel: true, seatType: true }, distinct: ["rowLabel"], orderBy: { rowLabel: "asc" } } },
      },
    },
  });

  return (
    <AdminFrame title="Theaters" current="/admin/theaters" searchParams={searchParams}>
      {venues.map((venue) => (
        <section key={venue.id} className={styles.card} aria-labelledby={`venue-${venue.id}`}>
          <header>
            <h2 id={`venue-${venue.id}`}>{venue.name}</h2>
            <p>{venue.addressLabel}</p>
          </header>
          {venue.auditoriums.length === 0 ? (
            <p className={styles.empty}>No screens yet. Add one below.</p>
          ) : (
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead><tr><th>Screen</th><th>Seats</th><th>Rows</th><th>Shows</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
                <tbody>
                  {venue.auditoriums.map((screen) => {
                    const count = (type: string) => screen.seats.filter((row) => row.seatType === type).length;
                    return (
                      <tr key={screen.id}>
                        <td><strong>{screen.name}</strong></td>
                        <td className="num">{screen.capacity}</td>
                        <td>{screen.seats.length} rows ({count("STANDARD")} Standard, {count("PREMIUM")} Premium, {count("VIP")} VIP)</td>
                        <td className="num">{screen._count.performances}</td>
                        <td>
                          <form action={deleteScreen} className={styles.actions}>
                            <input type="hidden" name="id" value={screen.id} />
                            <button className={`btn btn-secondary ${styles.danger}`} disabled={screen._count.performances > 0} title={screen._count.performances ? "Delete its shows first" : undefined}>Delete</button>
                          </form>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {venue.auditoriums.length === 0 && (
            <form action={deleteVenue}>
              <input type="hidden" name="id" value={venue.id} />
              <button className={`btn btn-secondary ${styles.danger}`}>Delete theater</button>
            </form>
          )}
        </section>
      ))}

      {venues.length > 0 && (
        <section className={styles.card} aria-labelledby="add-screen">
          <header>
            <h2 id="add-screen">Add a screen</h2>
            <p>Rows are lettered from the front, starting at A. The back rows become VIP, the rows in front of them Premium, and the rest Standard. You set the price of each category when you add a show.</p>
          </header>
          <form action={createScreen} className={styles.form}>
            <label className={styles.field}>Theater
              <select name="venueId" aria-label="Theater" required>{venues.map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}</select>
            </label>
            <label className={styles.field}>Screen name<input name="name" required maxLength={60} placeholder="Screen 1" /></label>
            <label className={styles.field}>Rows<input name="rows" type="number" required min={1} max={26} defaultValue={8} /></label>
            <label className={styles.field}>Seats per row<input name="seatsPerRow" type="number" required min={1} max={40} defaultValue={12} /></label>
            <label className={styles.field}>Premium rows<input name="premiumRows" type="number" required min={0} max={26} defaultValue={2} /></label>
            <label className={styles.field}>VIP rows<input name="vipRows" type="number" required min={0} max={26} defaultValue={2} /></label>
            <button className="btn btn-primary">Add screen</button>
          </form>
        </section>
      )}

      <section className={styles.card} aria-labelledby="add-venue">
        <header><h2 id="add-venue">Add a theater</h2></header>
        <form action={createVenue} className={styles.form}>
          <label className={styles.field}>Name<input name="name" required maxLength={100} placeholder="The Regent" /></label>
          <label className={styles.field}>Address<input name="addressLabel" required maxLength={200} placeholder="18 Market Square" /></label>
          <button className="btn btn-primary">Add theater</button>
        </form>
      </section>
    </AdminFrame>
  );
}
