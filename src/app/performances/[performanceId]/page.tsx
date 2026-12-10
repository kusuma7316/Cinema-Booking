import Link from "next/link";
import { notFound } from "next/navigation";

import { getCurrentCustomer } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { releaseExpiredHolds } from "@/lib/reservations";
import { SeatPicker } from "./seat-picker";
import styles from "./page.module.css";

export const instant = false;

type Props = { params: Promise<{ performanceId: string }>; searchParams: Promise<{ seats?: string }> };

export default async function PerformancePage({ params, searchParams }: Props) {
  const { performanceId } = await params;
  const initialSelected = (await searchParams).seats?.split(",").filter(Boolean) ?? []; // restored after sign-in
  const customer = await getCurrentCustomer();
  await releaseExpiredHolds(db, performanceId).catch(() => undefined); // invalid id → notFound below
  const performance = await db.performance
    .findUnique({ where: { id: performanceId }, include: { production: true, auditorium: { include: { venue: true } }, performanceSeats: { include: { seat: true } } } })
    .catch(() => null);
  if (!performance || performance.status !== "SCHEDULED" || performance.startsAt <= new Date()) notFound();

  const seats = performance.performanceSeats
    .sort((a, b) => a.seat.rowLabel.localeCompare(b.seat.rowLabel) || a.seat.seatNumber - b.seat.seatNumber)
    .map((item) => ({
      id: item.id,
      rowLabel: item.seat.rowLabel,
      seatNumber: item.seat.seatNumber,
      label: `${item.seat.rowLabel}${item.seat.seatNumber}`,
      seatType: item.seat.seatType,
      unitPrice: item.unitPrice.toString(),
      status: item.status,
    }));

  return (
    <main className="page theme-dark">
      <div className="container">
        <nav aria-label="Breadcrumb">
          <ol className="crumbs">
            <li><Link href="/productions">What&apos;s on</Link></li>
            <li><Link href={`/productions/${performance.productionId}`}>{performance.production.title}</Link></li>
            <li aria-current="page">Choose seats</li>
          </ol>
        </nav>
        <header className={styles.heading}>
          <h1>{performance.production.title}</h1>
          <p className="muted">
            <time dateTime={performance.startsAt.toISOString()}>{formatDate(performance.startsAt)} · <span className="num">{formatTime(performance.startsAt)}</span></time>
            {" · "}{performance.auditorium.venue.name}, {performance.auditorium.name}
          </p>
        </header>
        <SeatPicker performanceId={performance.id} seats={seats} signedIn={Boolean(customer)} verified={Boolean(customer?.emailVerifiedAt)} initialSelected={initialSelected} />
      </div>
    </main>
  );
}
