import Link from "next/link";

import styles from "./page.module.css";

const priorities = [
  "Browse films and theatre productions",
  "Choose a performance and view the seat map",
  "Reserve seats safely with database-backed transactions",
];

export default function Home() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <a className={styles.brand} href="#top" aria-label="Cinema Booking home">Cinema Booking</a>
        <span className={styles.badge}>Foundation in progress</span>
      </header>
      <section id="top" className={styles.hero} aria-labelledby="hero-title">
        <p className={styles.eyebrow}>Films and theatre, simply booked</p>
        <h1 id="hero-title">A reliable way to choose your next seat.</h1>
        <p className={styles.intro}>We are building a booking experience that keeps seat availability accurate, even when many people try to reserve at once.</p>
        <div className={styles.actions}>
          <Link className={styles.primaryAction} href="/productions">Browse productions</Link>
          <a href="#roadmap">View build progress</a>
        </div>
      </section>
      <section id="roadmap" className={styles.roadmap} aria-labelledby="roadmap-title">
        <div>
          <p className={styles.eyebrow}>First release</p>
          <h2 id="roadmap-title">What comes next</h2>
        </div>
        <ol>
          {priorities.map((priority, index) => (
            <li key={priority}><span>{String(index + 1).padStart(2, "0")}</span><p>{priority}</p></li>
          ))}
        </ol>
      </section>
    </main>
  );
}
