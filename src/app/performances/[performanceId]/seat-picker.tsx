"use client";

import Link from "next/link";
import { useState } from "react";

import styles from "./page.module.css";

type Seat = { id: string; label: string; rowLabel: string; seatNumber: number; seatType: string; unitPrice: string; status: "AVAILABLE" | "BOOKED" | "BLOCKED" };

const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

export function SeatPicker({ performanceId, seats }: { performanceId: string; seats: Seat[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const selectedSeats = seats.filter((seat) => selected.includes(seat.id));
  // Display only: the reservation API must recalculate prices from the database.
  const totalPence = selectedSeats.reduce((total, seat) => total + Math.round(Number(seat.unitPrice) * 100), 0);
  const toggleSeat = (seat: Seat) => {
    if (seat.status !== "AVAILABLE") return;
    setSelected((current) => current.includes(seat.id) ? current.filter((id) => id !== seat.id) : [...current, seat.id]);
  };

  return (
    <section className={styles.picker} aria-label="Seat selection">
      <div className={styles.legend}><span><i className={styles.available} />Available</span><span><i className={styles.selected} />Selected</span><span><i className={styles.booked} />Unavailable</span></div>
      <div className={styles.pricingLegend}><span className={styles.standard}>Standard £10</span><span className={styles.premium}>Premium £15</span><span className={styles.vip}>VIP £20</span></div>
      <p className={styles.screen}>Screen</p>
      <div className={styles.grid} role="group" aria-label="Seats">
        {seats.map((seat) => {
          const isSelected = selected.includes(seat.id);
          const price = currency.format(Number(seat.unitPrice));
          return <button key={seat.id} type="button" className={`${styles.seat} ${styles[seat.status.toLowerCase()]} ${styles[seat.seatType.toLowerCase()] ?? ""} ${isSelected ? styles.isSelected : ""}`} disabled={seat.status !== "AVAILABLE"} onClick={() => toggleSeat(seat)} aria-pressed={isSelected} aria-label={`${seat.label}, ${seat.seatType.toLowerCase()}, ${price}, ${isSelected ? "selected" : seat.status.toLowerCase()}`} title={`${seat.label} · ${seat.seatType} · ${price}`}>{seat.seatNumber}</button>;
        })}
      </div>
      <aside className={styles.summary} aria-live="polite">
        <div>
          <p>Your selection</p>
          <strong>{selectedSeats.length ? selectedSeats.map((seat) => seat.label).join(", ") : "Choose your seats"}</strong>
          <p>{selectedSeats.length} {selectedSeats.length === 1 ? "seat" : "seats"} · Total {currency.format(totalPence / 100)}</p>
        </div>
        {selectedSeats.length ? <Link href={{ pathname: "/reservations/review", query: { performanceId, seats: selected.join(",") } }}>Review reservation</Link> : <span className={styles.disabled}>Review reservation</span>}
      </aside>
    </section>
  );
}
