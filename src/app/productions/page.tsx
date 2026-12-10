import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { db } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import styles from "./page.module.css";

export const instant = false;
export const metadata: Metadata = { title: "What's on" };

const SHOWTIMES_PER_ROW = 4;

type Props = { searchParams: Promise<{ q?: string; type?: string }> };

export default async function ProductionsPage({ searchParams }: Props) {
  await connection(); // render per request: "upcoming" depends on the current time
  const now = new Date();
  const { q, type: rawType } = await searchParams;
  const search = q?.trim().slice(0, 100) ?? "";
  const type = rawType === "FILM" || rawType === "THEATRE" ? rawType : null;
  const [venue, productions] = await Promise.all([
    db.venue.findMany({ select: { name: true, addressLabel: true }, orderBy: { name: "asc" }, take: 2 }),
    db.production.findMany({
      where: { active: true, ...(search && { title: { contains: search, mode: "insensitive" } }), ...(type && { productionType: type }) },
      include: {
        performances: {
          where: { status: "SCHEDULED", startsAt: { gt: now } },
          orderBy: { startsAt: "asc" },
          take: SHOWTIMES_PER_ROW + 1,
        },
      },
      orderBy: { title: "asc" },
    }),
  ]);

  return (
    <main className="page theme-dark">
      <div className="container">
        <header className={styles.heading}>
          <h1>What&apos;s on</h1>
          {/* One theater: name it here. Several: each show's page says where it is. */}
          {venue.length === 1 && <p className="muted">{venue[0].name} · {venue[0].addressLabel}</p>}
        </header>

        <form className={styles.filters} role="search" action="/productions">
          <label className={styles.grow}>
            <span className="visually-hidden">Search by title</span>
            <input name="q" type="search" placeholder="Search by title" defaultValue={search} maxLength={100} />
          </label>
          {/* aria-label, not a wrapping label: a wrapping label would fold the option texts into the name */}
          <select name="type" aria-label="Type" defaultValue={type ?? ""}>
            <option value="">Films and theatre</option>
            <option value="FILM">Films</option>
            <option value="THEATRE">Theatre</option>
          </select>
          <button type="submit" className="btn btn-secondary">Search</button>
          {(search || type) && <Link href="/productions" className="link">Clear</Link>}
        </form>

        {productions.length === 0 ? (
          <p className={styles.empty}>
            {search || type ? <>Nothing matches your search. <Link href="/productions" className="link">Show everything that&apos;s on</Link></> : "No productions are on sale right now. New dates are added regularly, so please check back soon."}
          </p>
        ) : (
          <ul className={styles.list}>
            {productions.map((production) => {
              const showtimes = production.performances.slice(0, SHOWTIMES_PER_ROW);
              const hasMore = production.performances.length > SHOWTIMES_PER_ROW;
              return (
                <li key={production.id} className={styles.item}>
                  <div className={styles.lead}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded poster, already sized for display */}
                  {production.posterUrl && <img src={production.posterUrl} alt="" className={styles.poster} loading="lazy" />}
                  <div className={styles.info}>
                    <div className={styles.meta}>
                      <span className="badge">{production.productionType === "FILM" ? "Film" : "Theatre"}</span>
                      <span className="muted">{production.runtimeMinutes} min</span>
                    </div>
                    <h2><Link href={`/productions/${production.id}`} className={styles.title}>{production.title}</Link></h2>
                    <p className={styles.synopsis}>{production.synopsis}</p>
                  </div>
                  </div>
                  <div className={styles.times}>
                    {showtimes.length ? (
                      <>
                        <ul aria-label={`Upcoming performances of ${production.title}`}>
                          {showtimes.map((performance) => (
                            <li key={performance.id}>
                              <Link href={`/performances/${performance.id}`} className={styles.time}>
                                <span>{formatDate(performance.startsAt, "short")}</span>
                                <strong className="num">{formatTime(performance.startsAt)}</strong>
                              </Link>
                            </li>
                          ))}
                        </ul>
                        <Link href={`/productions/${production.id}`} className="link">
                          {hasMore ? "All dates and details" : "Details"}
                        </Link>
                      </>
                    ) : (
                      <p className="muted">No upcoming dates</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
