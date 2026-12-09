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
