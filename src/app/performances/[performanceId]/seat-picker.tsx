"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";

import { formatPrice, seatTypeName, toPence } from "@/lib/format";
import styles from "./page.module.css";

type Seat = { id: string; label: string; rowLabel: string; seatNumber: number; seatType: string; unitPrice: string; status: string };
type Band = { seatType: string; unitPrice: string; rows: { label: string; seats: Seat[] }[] };
type Props = { performanceId: string; seats: Seat[]; signedIn: boolean; verified: boolean; initialSelected: string[] };

const MAX_SEATS = 10; // matches the reservation API limit
const POLL_MS = 5000;

// Consecutive rows of the same category form one band (e.g. rows A–B Standard).
function toBands(seats: Seat[]) {
  const bands: Band[] = [];
  for (const seat of seats) {
    let band = bands.at(-1);
    let row = band?.rows.at(-1);
    if (!band || !row || row.label !== seat.rowLabel) {
      if (!band || band.seatType !== seat.seatType) {
        band = { seatType: seat.seatType, unitPrice: seat.unitPrice, rows: [] };
        bands.push(band);
      }
      row = { label: seat.rowLabel, seats: [] };
      band.rows.push(row);
    }
    row.seats.push(seat);
  }
  return bands;
}

const rowRange = (band: Band) => {
  const first = band.rows[0].label;
  const last = band.rows.at(-1)!.label;
  return first === last ? `Row ${first}` : `Rows ${first}–${last}`;
};

const listLabels = (labels: string[]) => `${labels.join(", ")} ${labels.length === 1 ? "was" : "were"}`;

const CheckIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

export function SeatPicker({ performanceId, seats, signedIn, verified, initialSelected }: Props) {
  const router = useRouter();
  const summaryTitleId = useId();
  const [statuses, setStatuses] = useState(() => Object.fromEntries(seats.map((seat) => [seat.id, seat.status])));
  const [selected, setSelected] = useState(() => initialSelected.filter((id) => statuses[id] === "AVAILABLE").slice(0, MAX_SEATS));
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const bands = toBands(seats);
  const selectedSeats = seats.filter((seat) => selected.includes(seat.id));
  // Display only: the reservation API recalculates prices from the database.
  const totalPence = selectedSeats.reduce((total, seat) => total + toPence(seat.unitPrice), 0);
  const returnPath = `/performances/${performanceId}?seats=${selected.join(",")}`;
  const signInHref = `/login?next=${encodeURIComponent(returnPath)}`;
  const verifyHref = `/verify-email?next=${encodeURIComponent(returnPath)}`;

  // Live availability: seats other customers hold or buy turn unavailable here within a few seconds.
  const refresh = useCallback(async () => {
    const response = await fetch(`/api/performances/${performanceId}/seats`, { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const latest: Record<string, string> = Object.fromEntries(((await response.json()).data as { id: string; status: string }[]).map((seat) => [seat.id, seat.status]));
    setStatuses(latest);
    setSelected((current) => {
      const lost = current.filter((id) => latest[id] !== "AVAILABLE");
      if (!lost.length) return current;
      setNotice(`${listLabels(lost.map((id) => seats.find((seat) => seat.id === id)?.label ?? id))} just taken by another customer and removed from your selection.`);
      return current.filter((id) => !lost.includes(id));
    });
  }, [performanceId, seats]);

  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && refresh();
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  const toggleSeat = (seat: Seat) => {
    if (statuses[seat.id] !== "AVAILABLE") return;
    if (selected.includes(seat.id)) {
      setSelected(selected.filter((id) => id !== seat.id));
      setNotice(null);
    } else if (selected.length >= MAX_SEATS) {
      setNotice(`You can book up to ${MAX_SEATS} seats at a time.`);
    } else {
      setSelected([...selected, seat.id]);
    }
  };

  // Places the 10-minute hold straight away, so nobody else can take these seats while you pay.
  async function reserve() {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ performanceId, performanceSeatIds: selected, idempotencyKey: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}` }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        router.push(`/reservations/payment/${body.data.id}`);
        return;
      }
      if (response.status === 401 || response.status === 403) {
        router.push(response.status === 401 ? signInHref : verifyHref);
        return;
      }
      setNotice(body.issues?.[0]?.message ?? body.error ?? "Something went wrong on our side. Please try again in a moment.");
      if (response.status === 409) await refresh();
    } catch {
      setNotice("We couldn't reach the booking service. Check your connection and try again.");
    }
    setBusy(false);
  }

  const action = (extraClass = "") => {
    if (!selectedSeats.length) return <span className={`btn btn-primary ${extraClass}`} aria-disabled="true">Continue</span>;
    if (!signedIn) return <Link href={signInHref} className={`btn btn-primary ${extraClass}`}>Sign in to continue</Link>;
    if (!verified) return <Link href={verifyHref} className={`btn btn-primary ${extraClass}`}>Confirm your email to continue</Link>;
    return (
      <button type="button" className={`btn btn-primary ${extraClass}`} disabled={busy} aria-busy={busy} onClick={reserve}>
        {busy ? "Holding seats…" : "Continue to payment"}
      </button>
    );
  };

  return (
    <div className={styles.layout}>
      <section className={styles.map} aria-label="Seat map">
        <ul className={styles.legend} aria-label="Key">
          <li><i className={styles.keyAvailable} />Available</li>
          <li><i className={styles.keySelected}><CheckIcon /></i>Selected</li>
          <li><i className={styles.keyUnavailable} />Unavailable</li>
        </ul>

        <div className={styles.scroller}>
          <div className={styles.seating}>
            <p className={styles.screen}>Screen</p>
            {bands.map((band) => (
              <div key={band.rows[0].label} className={styles.band} data-cat={band.seatType}>
                <p className={styles.bandHeader}>
                  <strong>{seatTypeName(band.seatType)}</strong>
                  <span className="num">{formatPrice(band.unitPrice)}</span>
                  <span>{rowRange(band)}</span>
                </p>
                {band.rows.map((row) => (
                  <div key={row.label} className={styles.row} role="group" aria-label={`Row ${row.label}, ${seatTypeName(band.seatType)}`}>
                    <span className={styles.rowLabel} aria-hidden="true">{row.label}</span>
                    {row.seats.map((seat, index) => {
                      const isSelected = selected.includes(seat.id);
                      const unavailable = statuses[seat.id] !== "AVAILABLE";
                      return (
                        <button
                          key={seat.id}
                          type="button"
                          className={`${styles.seat} ${index === Math.ceil(row.seats.length / 2) - 1 ? styles.aisle : ""}`}
                          data-cat={seat.seatType}
                          disabled={unavailable}
                          aria-pressed={isSelected}
                          aria-label={`Seat ${seat.label}, ${seatTypeName(seat.seatType)}, ${formatPrice(seat.unitPrice)}${unavailable ? ", unavailable" : ""}`}
                          title={`${seat.label} · ${seatTypeName(seat.seatType)} · ${formatPrice(seat.unitPrice)}`}
                          onClick={() => toggleSeat(seat)}
                        >
                          {isSelected ? <CheckIcon /> : seat.seatNumber}
                        </button>
                      );
                    })}
                    <span className={styles.rowLabel} aria-hidden="true">{row.label}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      <aside className={styles.summary} aria-labelledby={summaryTitleId}>
        <h2 id={summaryTitleId}>Your seats</h2>
        {selectedSeats.length === 0 ? (
          <p className="muted">Choose up to {MAX_SEATS} seats on the map. Prices are per seat and set by row.</p>
        ) : (
          <ul className={styles.selection}>
            {selectedSeats.map((seat) => (
              <li key={seat.id}>
                <span><strong>{seat.label}</strong> <span className="muted">{seatTypeName(seat.seatType)}</span></span>
                <span className="num">{formatPrice(seat.unitPrice)}</span>
                <button type="button" className={styles.remove} onClick={() => toggleSeat(seat)} aria-label={`Remove seat ${seat.label}`}>
                  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className={styles.total} aria-live="polite">
          <span>{selectedSeats.length} {selectedSeats.length === 1 ? "seat" : "seats"}</span>
          <strong className="num">{formatPrice(totalPence / 100)}</strong>
        </div>
        {notice && <p className={styles.notice} role="status">{notice}</p>}
        {action("btn-block")}
        <p className={styles.fine}>
          {!signedIn ? "You'll need an account to book. Your selection is kept while you sign in." : !verified ? "Confirm your email address to book. Your selection is kept." : "Your seats are held for 10 minutes while you pay."}
        </p>
      </aside>

      {selectedSeats.length > 0 && (
        <div className={styles.mobileBar}>
          <span><strong className="num">{formatPrice(totalPence / 100)}</strong> <span className="muted">· {selectedSeats.length} {selectedSeats.length === 1 ? "seat" : "seats"}</span></span>
          {action()}
        </div>
      )}
    </div>
  );
}
