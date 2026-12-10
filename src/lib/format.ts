// Shared display formatting. The venue is in the UK, so dates always show in UK time.
const timeZone = "Europe/London";
const gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

export const formatPrice = (value: number | string | { toString(): string }) => gbp.format(Number(value.toString()));

export const formatDate = (date: Date, style: "long" | "short" = "long") =>
  date.toLocaleDateString("en-GB", style === "long" ? { timeZone, weekday: "long", day: "numeric", month: "long" } : { timeZone, weekday: "short", day: "numeric", month: "short" });

export const formatTime = (date: Date) => date.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });

export const seatTypeNames: Record<string, string> = { STANDARD: "Standard", PREMIUM: "Premium", VIP: "VIP" };
export const seatTypeName = (seatType: string) => seatTypeNames[seatType] ?? seatType;

export const toPence = (value: number | string | { toString(): string }) => Math.round(Number(value.toString()) * 100);

const londonOffsetMs = (instant: number) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) - Math.floor(instant / 60_000) * 60_000;
};

/** "2026-07-01T19:30" typed as UK wall-clock time (what an admin means) → the real instant. Null if malformed. */
export function londonToUtc(local: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) return null;
  const wall = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]);
  // Two passes settle the offset across a GMT/BST change.
  let instant = wall - londonOffsetMs(wall);
  instant = wall - londonOffsetMs(instant);
  return new Date(instant);
}
