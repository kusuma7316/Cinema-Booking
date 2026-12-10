import { PDFDocument, rgb, StandardFonts, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";

import { getCurrentCustomer } from "@/lib/auth";
import { formatDate, formatPrice, formatTime, seatTypeName } from "@/lib/format";
import { getReservationDetails } from "@/lib/reservations";

const INK = rgb(0.11, 0.16, 0.19);
const MUTED = rgb(0.36, 0.42, 0.45);
const NIGHT = rgb(0.07, 0.1, 0.12);
const GOLD = rgb(0.95, 0.78, 0.42);

// The built-in PDF fonts only cover Western European characters; anything else becomes "?" rather than failing.
const safe = (font: PDFFont, text: string) =>
  [...text].map((char) => { try { font.encodeText(char); return char; } catch { return "?"; } }).join("");

export async function GET(_request: Request, { params }: RouteContext<"/api/reservations/[reservationId]/ticket">) {
  const customer = await getCurrentCustomer();
  if (!customer) return Response.json({ error: "Please sign in." }, { status: 401 });
  if (!customer.emailVerifiedAt) return Response.json({ error: "Please confirm your email address first." }, { status: 403 });

  const reservation = await getReservationDetails((await params).reservationId);
  // Someone else's booking, an unpaid one, or a cancelled one (its ticket code is cleared) all look the same: no ticket.
  if (!reservation || reservation.customerId !== customer.id || reservation.status !== "CONFIRMED" || !reservation.ticketCode) {
    return Response.json({ error: "Ticket not found." }, { status: 404 });
  }

  const { performance } = reservation;
  const payment = reservation.payments.find((item) => item.status === "SUCCEEDED");
  const seats = reservation.seats
    .map(({ performanceSeat: { seat } }) => ({ label: `${seat.rowLabel}${seat.seatNumber}`, type: seatTypeName(seat.seatType) }))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Ticket ${reservation.bookingReference}`);
  pdf.setAuthor("Cinema Booking");
  const page = pdf.addPage([420, 595]); // A5 portrait
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const text = (value: string, x: number, y: number, size: number, font = regular, color = INK) =>
    page.drawText(safe(font, value), { x, y, size, font, color });

  // Header band
  page.drawRectangle({ x: 0, y: 515, width: 420, height: 80, color: NIGHT });
  page.drawRectangle({ x: 32, y: 548, width: 16, height: 12, color: GOLD });
  text("Cinema Booking", 56, 549, 15, bold, rgb(1, 1, 1));
  text("Digital ticket", 32, 529, 10, regular, rgb(0.78, 0.82, 0.84));

  // Title
  text(performance.production.title, 32, 475, 22, bold);
  text(`${performance.auditorium.venue.name} · ${performance.auditorium.name}`, 32, 456, 11, regular, MUTED);

  // Facts, two columns
  const facts: [string, string][] = [
    ["Date", formatDate(performance.startsAt)],
    ["Time", formatTime(performance.startsAt)],
    ["Seats", seats.map((seat) => seat.label).join(", ")],
    ["Name", reservation.customer.displayName],
    ["Paid", payment ? formatPrice(payment.amount) : "-"],
    ["Payment reference", payment?.reference ?? "-"],
  ];
  facts.forEach(([label, value], index) => {
    const x = index % 2 === 0 ? 32 : 220;
    const y = 412 - Math.floor(index / 2) * 46;
    text(label.toUpperCase(), x, y, 8, bold, MUTED);
    text(value, x, y - 16, 12, bold);
  });
  text(seats.map((seat) => `${seat.label} ${seat.type}`).join("  ·  "), 32, 268, 9, regular, MUTED);

  // Perforation and QR stub
  for (let x = 32; x < 388; x += 10) page.drawLine({ start: { x, y: 248 }, end: { x: x + 5, y: 248 }, thickness: 1, color: rgb(0.75, 0.79, 0.8) });
  const qr = await pdf.embedPng(await QRCode.toBuffer(`KUSUMA-TICKET:${reservation.ticketCode}`, { type: "png", margin: 1, width: 400, errorCorrectionLevel: "M" }));
  page.drawImage(qr, { x: 32, y: 72, width: 156, height: 156 });
  text("BOOKING REFERENCE", 212, 200, 8, bold, MUTED);
  text(reservation.bookingReference, 212, 180, 18, bold);
  text("Show this QR code at the door.", 212, 150, 10, regular, MUTED);
  text("One entry per seat. Valid for this", 212, 136, 10, regular, MUTED);
  text("performance only.", 212, 122, 10, regular, MUTED);

  text("Cinema Booking · The Regent", 32, 40, 8, regular, MUTED);

  return new Response(Buffer.from(await pdf.save()), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="ticket-${reservation.bookingReference}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
