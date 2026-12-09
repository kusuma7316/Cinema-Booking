import Link from "next/link";
import { notFound } from "next/navigation";

import { db } from "@/lib/db";
import { releaseExpiredHolds } from "@/lib/reservations";
import { SeatPicker } from "./seat-picker";
import styles from "./page.module.css";

export const instant = false;

export default async function PerformancePage({ params }: { params: Promise<{ performanceId: string }> }) {
  const { performanceId } = await params;
  await releaseExpiredHolds(db, performanceId).catch(() => undefined); // invalid id → notFound below
  const performance = await db.performance.findUnique({ where: { id: performanceId }, include: { production: true, auditorium: { include: { venue: true } }, performanceSeats: { include: { seat: true }, orderBy: { seat: { rowLabel: "asc" } } } } });
  if (!performance || performance.status !== "SCHEDULED" || performance.startsAt <= new Date()) notFound();
  const seats = performance.performanceSeats.sort((a, b) => a.seat.rowLabel.localeCompare(b.seat.rowLabel) || a.seat.seatNumber - b.seat.seatNumber).map((item) => ({ id: item.id, rowLabel: item.seat.rowLabel, seatNumber: item.seat.seatNumber, label: `${item.seat.rowLabel}${item.seat.seatNumber}`, seatType: item.seat.seatType, unitPrice: item.unitPrice.toString(), status: item.status }));

  return <main className={styles.page}><header className={styles.header}><Link href={`/productions/${performance.productionId}`} className={styles.back}>← {performance.production.title}</Link><span>Cinema Booking</span></header><section className={styles.intro}><p>Choose your seats</p><h1>{performance.production.title}</h1><span>{performance.auditorium.venue.name} · {performance.auditorium.name} · {performance.startsAt.toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long" })}, {performance.startsAt.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })}</span></section><SeatPicker performanceId={performance.id} seats={seats} /></main>;
}
