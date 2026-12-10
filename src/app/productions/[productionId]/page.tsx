import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { db } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import styles from "./page.module.css";

export const instant = false;

const LOW_AVAILABILITY = 10;

export default async function ProductionPage({ params }: { params: Promise<{ productionId: string }> }) {
  const { productionId } = await params;
  await connection(); // "upcoming" depends on the current time, so render per request
  const production = await db.production
    .findUnique({
      where: { id: productionId },
      include: {
        performances: {
          where: { status: "SCHEDULED", startsAt: { gt: new Date() } },
          include: {
            auditorium: { include: { venue: true } },
            _count: { select: { performanceSeats: { where: { status: "AVAILABLE" } } } },
          },
          orderBy: { startsAt: "asc" },
        },
      },
    })
    .catch(() => null); // malformed id

  if (!production || !production.active) notFound();

  return (
    <main className="page theme-dark">
      <div className="container">
        <nav aria-label="Breadcrumb">
          <ol className="crumbs">
            <li><Link href="/productions">What&apos;s on</Link></li>
            <li aria-current="page">{production.title}</li>
          </ol>
        </nav>

        <header className={styles.hero}>
          {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded poster */}
          {production.posterUrl && <img src={production.posterUrl} alt={`Poster for ${production.title}`} className={styles.poster} />}
          <div>
          <div className={styles.meta}>
            <span className="badge">{production.productionType === "FILM" ? "Film" : "Theatre"}</span>
            <span className="muted">{production.runtimeMinutes} min</span>
          </div>
          <h1>{production.title}</h1>
          <p className={styles.synopsis}>{production.synopsis}</p>
          </div>
        </header>

        <section aria-label="Performances" className={styles.section}>
          <h2>Performances</h2>
          {production.performances.length === 0 ? (
            <p className={`muted ${styles.empty}`}>There are no upcoming performances. New dates will appear here when they go on sale.</p>
          ) : (
            <ul className={styles.performances}>
              {production.performances.map((performance) => {
                const available = performance._count.performanceSeats;
                return (
                  <li key={performance.id} className={styles.performance}>
                    <time dateTime={performance.startsAt.toISOString()} className={styles.when}>
                      <strong>{formatDate(performance.startsAt)}</strong>
                      <span className="num">{formatTime(performance.startsAt)}</span>
                    </time>
                    <span className={styles.where}>{performance.auditorium.venue.name} · {performance.auditorium.name}</span>
                    <span className={available === 0 ? styles.soldOut : available <= LOW_AVAILABILITY ? styles.low : styles.available}>
                      {available === 0 ? "Sold out" : available <= LOW_AVAILABILITY ? `Only ${available} seats left` : `${available} seats available`}
                    </span>
                    {available > 0 ? (
                      <Link href={`/performances/${performance.id}`} className="btn btn-primary">Choose seats</Link>
                    ) : (
                      <span className="btn btn-secondary" aria-disabled="true">Sold out</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
