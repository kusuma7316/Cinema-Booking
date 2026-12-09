import Link from "next/link";
import { connection } from "next/server";

import { db } from "@/lib/db";
import styles from "./page.module.css";

export const instant = false;

export default async function ProductionsPage() {
  await connection(); // render per request: "upcoming" depends on the current time
  const productions = await db.production.findMany({
    where: { active: true },
    include: {
      performances: {
        where: { status: "SCHEDULED", startsAt: { gt: new Date() } },
        orderBy: { startsAt: "asc" },
        take: 1,
      },
    },
    orderBy: { title: "asc" },
  });

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>Cinema Booking</Link>
        <Link href="/" className={styles.back}>Home</Link>
      </header>
      <section className={styles.intro} aria-labelledby="catalogue-title">
        <p>Now showing</p>
        <h1 id="catalogue-title">Find your next performance.</h1>
        <span>{productions.length} fictional productions available</span>
      </section>
      <section className={styles.grid} aria-label="Available productions">
        {productions.map((production) => {
          const nextPerformance = production.performances[0];
          return (
            <Link key={production.id} href={`/productions/${production.id}`} className={styles.card}>
              <p className={styles.type}>{production.productionType === "FILM" ? "Film" : "Theatre"}</p>
              <h2>{production.title}</h2>
              <p className={styles.synopsis}>{production.synopsis}</p>
              <div className={styles.meta}>
                <span>{production.runtimeMinutes} min</span>
                {nextPerformance ? <time dateTime={nextPerformance.startsAt.toISOString()}>{nextPerformance.startsAt.toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" })}</time> : <span>Dates soon</span>}
              </div>
            </Link>
          );
        })}
      </section>
    </main>
  );
}
