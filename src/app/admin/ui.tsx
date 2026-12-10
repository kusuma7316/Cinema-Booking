import Link from "next/link";

import styles from "./admin.module.css";

export type AdminSearchParams = Promise<{ ok?: string; error?: string }>;

const sections = [
  { href: "/admin/shows", label: "Shows" },
  { href: "/admin/movies", label: "Movies" },
  { href: "/admin/theaters", label: "Theaters" },
];

/** Page frame: title, section tabs and the result of the last action. */
export async function AdminFrame({ title, current, searchParams, children }: { title: string; current: string; searchParams: AdminSearchParams; children: React.ReactNode }) {
  const { ok, error } = await searchParams;
  return (
    <main className="page theme-light">
      <div className="container">
        <header className={styles.heading}>
          <p className="muted">Admin</p>
          <h1>{title}</h1>
          <nav className={styles.tabs} aria-label="Admin sections">
            {sections.map((section) => (
              <Link key={section.href} href={section.href} className={styles.tab} aria-current={section.href === current ? "page" : undefined}>{section.label}</Link>
            ))}
          </nav>
        </header>
        {error && <p className="alert alert-danger" role="alert">{error}</p>}
        {ok && <p className={`alert ${styles.ok}`} role="status">{ok}</p>}
        <div className={styles.stack}>{children}</div>
      </div>
    </main>
  );
}
