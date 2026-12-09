import Link from "next/link";
import { notFound } from "next/navigation";

import { db } from "@/lib/db";
import styles from "./page.module.css";

export const instant = false;

export default async function ProductionPage({ params }: { params: Promise<{ productionId: string }> }) {
  const { productionId } = await params;
  const production = await db.production.findUnique({
    where: { id: productionId },
    include: {
      performances: {
        where: { status: "SCHEDULED", startsAt: { gt: new Date() } },
        include: { auditorium: { include: { venue: true } } },
        orderBy: { startsAt: "asc" },
      },
    },
  });

  if (!production || !production.active) notFound();

  return (
    <main className={styles.page}>
      <header className={styles.header}><Link href="/" className={styles.brand}>Cinema Booking</Link><Link href="/productions" className={styles.back}>All productions</Link></header>
      <section className={styles.hero}>
        <p>{production.productionType === "FILM" ? "Film" : "Theatre"}</p>
        <h1>{production.title}</h1>
        <span>{production.runtimeMinutes} minutes</span>
        <p className={styles.synopsis}>{production.synopsis}</p>
      </section>
      <section className={styles.performances} aria-labelledby="performances-title">
        <div><p>Choose a performance</p><h2 id="performances-title">Upcoming dates</h2></div>
        {production.performances.map((performance) => (
          <Link key={performance.id} href={`/performances/${performance.id}`} className={styles.performance}>
            <time dateTime={performance.startsAt.toISOString()}>{performance.startsAt.toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" })}</time>
            <span>{performance.startsAt.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })}</span>
            <span>{performance.auditorium.venue.name} · {performance.auditorium.name}</span>
            <b>Choose seats →</b>
          </Link>
        ))}
      </section>
    </main>
  );
}
