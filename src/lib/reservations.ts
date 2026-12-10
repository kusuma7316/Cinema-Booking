import "server-only";

import { randomBytes } from "node:crypto";
import { z } from "zod";

import { Prisma } from "../../generated/prisma/client";
import { db } from "@/lib/db";

export const HOLD_MINUTES = 10;
export const MAX_HELD_SEATS_PER_CUSTOMER = 10; // stops one account holding a whole house, again and again

export const reservationRequestSchema = z.object({
  performanceId: z.uuid(),
  performanceSeatIds: z.array(z.uuid()).min(1, "Select at least one seat.").max(10, "You can book up to 10 seats at once."),
  idempotencyKey: z.string().trim().min(8).max(100),
});

export type ReservationRequest = z.infer<typeof reservationRequestSchema>;

export class BookingError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const newReference = (prefix: string) => `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;

// Lazy expiry: unpaid holds past expires_at are released whenever someone views or books the performance.
// ponytail: no background job, add a scheduled sweep if stale HELD seats ever show up in reports.
export async function releaseExpiredHolds(client: Prisma.TransactionClient, performanceId: string) {
  await client.$executeRaw`
    WITH expired AS (
      UPDATE reservations SET status = 'EXPIRED', updated_at = now()
      WHERE performance_id = ${performanceId}::uuid AND status = 'PENDING_PAYMENT' AND expires_at < now()
      RETURNING id
    ), released AS (
      UPDATE reservation_seats SET status = 'RELEASED'
      WHERE reservation_id IN (SELECT id FROM expired) AND status = 'ACTIVE'
      RETURNING performance_seat_id
    ), failed_payments AS (
      UPDATE payments SET status = 'FAILED', updated_at = now()
      WHERE reservation_id IN (SELECT id FROM expired) AND status = 'PENDING'
    )
    UPDATE performance_seats SET status = 'AVAILABLE', version = version + 1, updated_at = now()
    WHERE id IN (SELECT performance_seat_id FROM released) AND status = 'HELD'`;
}

const reservationSummary = {
  include: {
    seats: { include: { performanceSeat: { include: { seat: true } } } },
    payments: true,
  },
} satisfies Prisma.ReservationDefaultArgs;

function toResponse(reservation: Prisma.ReservationGetPayload<typeof reservationSummary>) {
  return {
    id: reservation.id,
    bookingReference: reservation.bookingReference,
    status: reservation.status,
    expiresAt: reservation.expiresAt,
    total: reservation.payments[0]?.amount.toFixed(2) ?? "0.00",
    currency: "GBP",
    seats: reservation.seats.map((item) => ({
      label: `${item.performanceSeat.seat.rowLabel}${item.performanceSeat.seat.seatNumber}`,
      seatType: item.performanceSeat.seat.seatType,
      unitPrice: item.unitPrice.toFixed(2),
    })),
  };
}

// The customer always comes from the signed-in session, never from the request body.
export async function createReservation(input: ReservationRequest, customerId: string) {
  const seatIds = [...new Set(input.performanceSeatIds)];
  const customer = { id: customerId };

  try {
    return await db.$transaction(async (tx) => {
      const performance = await tx.performance.findUnique({ where: { id: input.performanceId }, select: { status: true, startsAt: true } });
      if (performance?.status !== "SCHEDULED") throw new BookingError("This performance is not available for booking.", 404);
      if (performance.startsAt <= new Date()) throw new BookingError("This performance has already started and can no longer be booked.", 409);

      await releaseExpiredHolds(tx, input.performanceId);

      // Row locks, taken in id order so overlapping requests queue instead of deadlocking.
      const seats = await tx.$queryRaw<{ id: string; status: string; unit_price: string }[]>`
        SELECT id::text, status::text, unit_price::text FROM performance_seats
        WHERE id = ANY(${seatIds}::uuid[]) AND performance_id = ${input.performanceId}::uuid
        ORDER BY id FOR UPDATE`;

      // Checked after the locks: a duplicate request waits for the first one, then gets its result.
      const existing = await tx.reservation.findUnique({
        where: { customerId_idempotencyKey: { customerId: customer.id, idempotencyKey: input.idempotencyKey } },
        ...reservationSummary,
      });
      if (existing) return { created: false, reservation: toResponse(existing) };

      if (seats.length !== seatIds.length) throw new BookingError("One or more seats do not belong to this performance.", 400);
      if (seats.some((seat) => seat.status !== "AVAILABLE")) {
        throw new BookingError("Sorry, one or more of these seats has just been taken. Please choose different seats.", 409);
      }

      const alreadyHeld = await tx.reservationSeat.count({
        where: { status: "ACTIVE", reservation: { customerId: customer.id, status: "PENDING_PAYMENT", expiresAt: { gt: new Date() } } },
      });
      if (alreadyHeld + seats.length > MAX_HELD_SEATS_PER_CUSTOMER) {
        throw new BookingError(`You already have seats on hold. Complete or cancel that booking first (up to ${MAX_HELD_SEATS_PER_CUSTOMER} seats can be held at once).`, 429);
      }

      // Prices come from the database, never from the browser.
      const total = seats.reduce((sum, seat) => sum.plus(seat.unit_price), new Prisma.Decimal(0));

      await tx.performanceSeat.updateMany({ where: { id: { in: seatIds } }, data: { status: "HELD", version: { increment: 1 } } });

      const reservation = await tx.reservation.create({
        data: {
          customerId: customer.id,
          performanceId: input.performanceId,
          status: "PENDING_PAYMENT",
          bookingReference: newReference("KB"),
          idempotencyKey: input.idempotencyKey,
          expiresAt: new Date(Date.now() + HOLD_MINUTES * 60_000),
          seats: { create: seats.map((seat) => ({ performanceSeatId: seat.id, unitPrice: seat.unit_price })) },
          payments: { create: { amount: total, reference: newReference("PAY") } },
        },
        ...reservationSummary,
      });

      return { created: true, reservation: toResponse(reservation) };
    });
  } catch (error) {
    // Same idempotency key sent at the same moment for different seats: the unique index rejects the second.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new BookingError("This booking request was already submitted.", 409);
    }
    throw error;
  }
}

export const paymentRequestSchema = z.object({
  reservationId: z.uuid(),
  outcome: z.enum(["SUCCESS", "FAILURE"]),
  idempotencyKey: z.string().trim().min(8).max(100),
});

export type PaymentRequest = z.infer<typeof paymentRequestSchema>;

// Mock payment. The browser only chooses the simulated outcome; amounts and every status change come from the database.
export async function payReservation(input: PaymentRequest, customerId: string) {
  // Someone else's booking looks exactly like a missing one.
  const target = await db.reservation.findFirst({ where: { id: input.reservationId, customerId }, select: { performanceId: true } });
  if (!target) throw new BookingError("Reservation not found.", 404);
  await releaseExpiredHolds(db, target.performanceId);

  return db.$transaction(async (tx) => {
    // Lock order matches the rest of the app (reservation, then seats), so payments and bookings can't deadlock.
    const [reservation] = await tx.$queryRaw<{ status: string; expired: boolean; started: boolean }[]>`
      SELECT r.status::text, r.expires_at <= now() AS expired, p.starts_at <= now() AS started
      FROM reservations r JOIN performances p ON p.id = r.performance_id
      WHERE r.id = ${input.reservationId}::uuid
      FOR UPDATE OF r`;

    // Same attempt sent twice (double-click, retry): return what happened the first time.
    const previous = await tx.payment.findUnique({
      where: { reservationId_idempotencyKey: { reservationId: input.reservationId, idempotencyKey: input.idempotencyKey } },
    });
    if (previous) return { reservationStatus: reservation.status, paymentStatus: previous.status, paymentReference: previous.reference, amount: previous.amount.toFixed(2) };

    if (reservation.status === "CONFIRMED") throw new BookingError("This booking has already been paid.", 409);
    if (reservation.status !== "PENDING_PAYMENT" || reservation.expired) {
      throw new BookingError("Your seat hold has expired. Please choose your seats again.", 409);
    }
    if (reservation.started) throw new BookingError("This performance has already started and can no longer be paid for.", 409);

    // Exactly one PENDING payment exists while a reservation awaits payment (created with the hold, renewed after each failure).
    const pending = await tx.payment.findFirstOrThrow({ where: { reservationId: input.reservationId, status: "PENDING" } });

    if (input.outcome === "FAILURE") {
      await tx.payment.update({ where: { id: pending.id }, data: { status: "FAILED", idempotencyKey: input.idempotencyKey } });
      await tx.payment.create({ data: { reservationId: input.reservationId, amount: pending.amount, reference: newReference("PAY") } });
      return { reservationStatus: "PENDING_PAYMENT", paymentStatus: "FAILED", paymentReference: pending.reference, amount: pending.amount.toFixed(2) };
    }

    const seats = await tx.$queryRaw<{ status: string }[]>`
      SELECT ps.status::text FROM performance_seats ps
      JOIN reservation_seats rs ON rs.performance_seat_id = ps.id
      WHERE rs.reservation_id = ${input.reservationId}::uuid AND rs.status = 'ACTIVE'
      ORDER BY ps.id FOR UPDATE OF ps`;
    if (!seats.length || seats.some((seat) => seat.status !== "HELD")) {
      throw new BookingError("Your seats are no longer held. Please choose your seats again.", 409);
    }

    await tx.payment.update({ where: { id: pending.id }, data: { status: "SUCCEEDED", idempotencyKey: input.idempotencyKey } });
    await tx.reservation.update({ where: { id: input.reservationId }, data: { status: "CONFIRMED", ticketCode: randomBytes(16).toString("hex") } });
    await tx.performanceSeat.updateMany({
      where: { reservationSeats: { some: { reservationId: input.reservationId, status: "ACTIVE" } } },
      data: { status: "BOOKED", version: { increment: 1 } },
    });
    return { reservationStatus: "CONFIRMED", paymentStatus: "SUCCEEDED", paymentReference: pending.reference, amount: pending.amount.toFixed(2) };
  });
}

export async function getReservationDetails(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  return db.reservation.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, displayName: true, email: true } }, // never load the password hash for display
      performance: { include: { production: true, auditorium: { include: { venue: true } } } },
      seats: { include: { performanceSeat: { include: { seat: true } } } },
      payments: { orderBy: { createdAt: "asc" } },
    },
  });
}

export type ReservationDetails = NonNullable<Awaited<ReturnType<typeof getReservationDetails>>>;

export const holdRemainingMs = (reservation: { status: string; expiresAt: Date | null }) =>
  reservation.status === "PENDING_PAYMENT" && reservation.expiresAt ? Math.max(0, reservation.expiresAt.getTime() - Date.now()) : 0;

export const CANCELLATION_CUTOFF_HOURS = 2;

type CancelResult = { status: string; refundReference: string | null; refundAmount: string | null };

/**
 * Customer cancellation, all in one transaction (nothing is half-applied if any step fails):
 * - unpaid hold: seats go straight back on sale;
 * - paid booking, at least CANCELLATION_CUTOFF_HOURS before the show: the payment is refunded (simulated) with an
 *   RF- reference, seats go back on sale and the ticket's QR code stops being valid.
 * Repeating the request returns the original outcome; it never refunds twice.
 */
export async function cancelReservation(reservationId: string, customerId: string): Promise<CancelResult> {
  if (!z.uuid().safeParse(reservationId).success) throw new BookingError("Reservation not found.", 404);
  return db.$transaction(async (tx) => {
    const [reservation] = await tx.$queryRaw<{ status: string; too_late: boolean }[]>`
      SELECT r.status::text, p.starts_at - make_interval(hours => ${CANCELLATION_CUTOFF_HOURS}) <= now() AS too_late
      FROM reservations r JOIN performances p ON p.id = r.performance_id
      WHERE r.id = ${reservationId}::uuid AND r.customer_id = ${customerId}::uuid
      FOR UPDATE OF r`;
    if (!reservation) throw new BookingError("Reservation not found.", 404);

    const refund = () => tx.payment.findFirst({ where: { reservationId, status: "REFUNDED" }, select: { refundReference: true, amount: true } });
    if (reservation.status === "CANCELLED") {
      const refunded = await refund();
      return { status: "CANCELLED", refundReference: refunded?.refundReference ?? null, refundAmount: refunded?.amount.toFixed(2) ?? null };
    }
    if (reservation.status !== "PENDING_PAYMENT" && reservation.status !== "CONFIRMED") {
      return { status: reservation.status, refundReference: null, refundAmount: null };
    }
    const paid = reservation.status === "CONFIRMED";
    if (paid && reservation.too_late) {
      throw new BookingError(`Bookings can be cancelled online up to ${CANCELLATION_CUTOFF_HOURS} hours before the performance starts.`, 409);
    }

    // Lock the seats in id order (same order as booking) so cancellations and new bookings can't deadlock.
    await tx.$queryRaw`
      SELECT ps.id FROM performance_seats ps JOIN reservation_seats rs ON rs.performance_seat_id = ps.id
      WHERE rs.reservation_id = ${reservationId}::uuid AND rs.status = 'ACTIVE'
      ORDER BY ps.id FOR UPDATE OF ps`;
    await tx.$executeRaw`
      WITH released AS (
        UPDATE reservation_seats SET status = 'RELEASED'
        WHERE reservation_id = ${reservationId}::uuid AND status = 'ACTIVE'
        RETURNING performance_seat_id
      )
      UPDATE performance_seats SET status = 'AVAILABLE', version = version + 1, updated_at = now()
      WHERE id IN (SELECT performance_seat_id FROM released) AND status IN ('HELD', 'BOOKED')`;

    let refundReference: string | null = null;
    let refundAmount: string | null = null;
    if (paid) {
      const payment = await tx.payment.findFirstOrThrow({ where: { reservationId, status: "SUCCEEDED" } });
      refundReference = newReference("RF");
      refundAmount = payment.amount.toFixed(2);
      // Simulated refund: a real gateway call would go here, and its failure would abort this transaction.
      await tx.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED", refundReference, refundedAt: new Date() } });
    } else {
      await tx.payment.updateMany({ where: { reservationId, status: "PENDING" }, data: { status: "FAILED" } });
    }
    await tx.reservation.update({ where: { id: reservationId }, data: { status: "CANCELLED", cancelledAt: new Date(), ticketCode: null } });
    return { status: "CANCELLED", refundReference, refundAmount };
  });
}

export type BookingCategory = "upcoming" | "pending" | "past" | "cancelled" | "expired";
export const BOOKING_CATEGORIES: { key: BookingCategory; label: string }[] = [
  { key: "upcoming", label: "Upcoming" },
  { key: "pending", label: "Awaiting payment" },
  { key: "past", label: "Past" },
  { key: "cancelled", label: "Cancelled" },
  { key: "expired", label: "Expired" },
];

export function bookingCategory(reservation: { status: string; expiresAt: Date | null; performance: { startsAt: Date } }): BookingCategory {
  if (reservation.status === "CANCELLED") return "cancelled";
  if (reservation.status === "CONFIRMED") return reservation.performance.startsAt > new Date() ? "upcoming" : "past";
  if (reservation.status === "PENDING_PAYMENT" && holdRemainingMs(reservation) > 0) return "pending";
  return "expired";
}

/** Server-side cutoff check for showing the cancel button; the transaction re-checks with the database clock. */
export const canCancelOnline = (reservation: { status: string; performance: { startsAt: Date } }) =>
  reservation.status === "PENDING_PAYMENT" ||
  (reservation.status === "CONFIRMED" && reservation.performance.startsAt.getTime() - Date.now() > CANCELLATION_CUTOFF_HOURS * 3_600_000);

// ponytail: newest 500 only; add pagination if a single customer ever gets near that many bookings.
export async function listCustomerReservations(customerId: string) {
  return db.reservation.findMany({
    where: { customerId },
    take: 500,
    include: {
      performance: { include: { production: true, auditorium: { include: { venue: true } } } },
      seats: { include: { performanceSeat: { include: { seat: true } } } },
      payments: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });
}

// Lightweight availability for the live seat map.
export async function getSeatStatuses(performanceId: string) {
  if (!z.uuid().safeParse(performanceId).success) return null;
  await releaseExpiredHolds(db, performanceId);
  return db.performanceSeat.findMany({ where: { performanceId }, select: { id: true, status: true } });
}
