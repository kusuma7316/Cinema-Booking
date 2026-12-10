import type { Metadata } from "next";
import Link from "next/link";

import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { deleteMovie } from "../actions";
import { AdminFrame, type AdminSearchParams } from "../ui";
import { MovieForm } from "./movie-form";
import styles from "../admin.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Movies · Admin" };

export default async function MoviesPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdmin();
  const movies = await db.production.findMany({ orderBy: { title: "asc" }, include: { _count: { select: { performances: true } } } });

  return (
    <AdminFrame title="Movies and shows on stage" current="/admin/movies" searchParams={searchParams}>
      <section className={styles.card} aria-labelledby="movie-list">
        <header><h2 id="movie-list">All titles</h2></header>
        {movies.length === 0 ? (
          <p className={styles.empty}>No titles yet. Add one below.</p>
        ) : (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead><tr><th><span className="visually-hidden">Poster</span></th><th>Title</th><th>Type</th><th>Length</th><th>Status</th><th>Shows</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>
                {movies.map((movie) => (
                  <tr key={movie.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of an uploaded file */}
                    <td>{movie.posterUrl ? <img src={movie.posterUrl} alt="" className={styles.thumb} /> : <span className={styles.thumb} style={{ display: "block" }} />}</td>
                    <td><strong>{movie.title}</strong></td>
                    <td>{movie.productionType === "FILM" ? "Film" : "Theatre"}</td>
                    <td className="num">{movie.runtimeMinutes} min</td>
                    <td>{movie.active ? "On sale" : "Hidden"}</td>
                    <td className="num">{movie._count.performances}</td>
                    <td>
                      <div className={styles.actions}>
                        <Link href={`/admin/movies/${movie.id}`} className="btn btn-secondary">Edit</Link>
                        <form action={deleteMovie}>
                          <input type="hidden" name="id" value={movie.id} />
                          <button className={`btn btn-secondary ${styles.danger}`} disabled={movie._count.performances > 0} title={movie._count.performances ? "Has shows: untick “On sale” to hide it instead" : undefined}>Delete</button>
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

      <section className={styles.card} aria-labelledby="add-movie">
        <header><h2 id="add-movie">Add a title</h2></header>
        <MovieForm />
      </section>
    </AdminFrame>
  );
}
