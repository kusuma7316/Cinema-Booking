import { MAX_POSTER_MB } from "@/lib/admin";
import { saveMovie } from "../actions";
import styles from "../admin.module.css";

type Movie = { id: string; title: string; productionType: string; synopsis: string; runtimeMinutes: number; active: boolean; posterUrl: string | null };

export function MovieForm({ movie }: { movie?: Movie }) {
  return (
    <form action={saveMovie} className={styles.form}>
      {movie && <input type="hidden" name="id" value={movie.id} />}
      <label className={styles.field}>Title<input name="title" required maxLength={150} defaultValue={movie?.title} /></label>
      <label className={styles.field}>Type
        <select name="productionType" aria-label="Type" defaultValue={movie?.productionType ?? "FILM"}>
          <option value="FILM">Film</option>
          <option value="THEATRE">Theatre</option>
        </select>
      </label>
      <label className={styles.field}>Running time (minutes)<input name="runtimeMinutes" type="number" required min={1} max={600} defaultValue={movie?.runtimeMinutes ?? 120} /></label>
      <label className={styles.check}><input name="active" type="checkbox" defaultChecked={movie?.active ?? true} />On sale</label>
      <label className={`${styles.field} ${styles.wide}`}>Description<textarea name="synopsis" required maxLength={2000} defaultValue={movie?.synopsis} /></label>
      <label className={`${styles.field} ${styles.wide}`}>
        {movie?.posterUrl ? "Replace poster" : "Poster"}
        <input name="poster" type="file" accept="image/jpeg,image/png,image/webp" />
        <span className={styles.hint}>JPG, PNG or WebP, up to {MAX_POSTER_MB} MB. Optional.</span>
      </label>
      <button className="btn btn-primary">{movie ? "Save changes" : "Add movie"}</button>
    </form>
  );
}
