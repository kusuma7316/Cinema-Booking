import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { AdminFrame, type AdminSearchParams } from "../../ui";
import { MovieForm } from "../movie-form";
import styles from "../../admin.module.css";

export const instant = false;
export const metadata: Metadata = { title: "Edit title · Admin" };

export default async function EditMoviePage({ params, searchParams }: { params: Promise<{ movieId: string }>; searchParams: AdminSearchParams }) {
  await requireAdmin();
  const movie = await db.production.findUnique({ where: { id: (await params).movieId } }).catch(() => null); // malformed id
  if (!movie) notFound();

  return (
    <AdminFrame title={`Edit ${movie.title}`} current="/admin/movies" searchParams={searchParams}>
      <section className={styles.card} aria-label="Details">
        {/* eslint-disable-next-line @next/next/no-img-element -- uploaded poster preview */}
        {movie.posterUrl && <img src={movie.posterUrl} alt={`Current poster for ${movie.title}`} style={{ width: 120, borderRadius: 6 }} />}
        <MovieForm movie={movie} />
      </section>
      <p><Link href="/admin/movies" className="link">Back to all titles</Link></p>
    </AdminFrame>
  );
}
