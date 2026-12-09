import Link from "next/link";

import { db } from "@/lib/db";
import { releaseExpiredHolds } from "@/lib/reservations";
import { CheckoutForm } from "./checkout-form";
import styles from "./page.module.css";

export const instant = false;

const seatTypeNames: Record<string, string> = { STANDARD: "Standard", PREMIUM: "Premium", VIP: "VIP" };
const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

export default async function ReservationReviewPage({ searchParams }: { searchParams: Promise<{ performanceId?: string; seats?: string }> }) {
  const { performanceId, seats } = await searchParams;
  if (performanceId) await releaseExpiredHolds(db, performanceId).catch(() => undefined); // invalid id → empty state below
  const selectedIds = [...new Set(seats?.split(",").filter(Boolean) ?? [])];
  const performance = performanceId ? await db.performance.findUnique({ where: { id: performanceId }, include: { production: true, auditorium: { include: { venue: true } }, performanceSeats: { where: { id: { in: selectedIds } }, include: { seat: true } } } }) : null;

  const selectedSeats = performance?.performanceSeats.filter((seat) => seat.status === "AVAILABLE").sort((a, b) => a.seat.rowLabel.localeCompare(b.seat.rowLabel) || a.seat.seatNumber - b.seat.seatNumber) ?? [];
  // Display only: the reservation API must recalculate prices from the database.
  const totalPence = selectedSeats.reduce((total, seat) => total + Math.round(Number(seat.unitPrice) * 100), 0);

  return <main className={styles.page}><header className={styles.header}><Link href={performance ? `/performances/${performance.id}` : "/productions"}>← Back to seats</Link><span>Cinema Booking</span></header><section className={styles.content}><p>Reservation review</p><h1>Almost there.</h1>{performance && selectedSeats.length ? <div className={styles.card}><div><h2>{performance.production.title}</h2><span>{performance.auditorium.venue.name} · {performance.auditorium.name}</span><time dateTime={performance.startsAt.toISOString()}>{performance.startsAt.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} at {performance.startsAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time></div><div className={styles.seatList}><h3>Selected seats</h3>{selectedSeats.map((item) => <div key={item.id} className={styles.seatRow}><span>{item.seat.rowLabel}{item.seat.seatNumber} · {seatTypeNames[item.seat.seatType] ?? item.seat.seatType}</span><strong>{currency.format(Number(item.unitPrice))}</strong></div>)}</div><dl><div><dt>Total seats</dt><dd>{selectedSeats.length}</dd></div><div><dt>Booking total</dt><dd>{currency.format(totalPence / 100)}</dd></div></dl><CheckoutForm performanceId={performance.id} performanceSeatIds={selectedSeats.map((item) => item.id)} /></div> : <div className={styles.empty}><h2>No available seats selected</h2><p>Please return to the seat map and choose one or more available seats.</p><Link href="/productions">Browse productions</Link></div>}</section></main>;
}
