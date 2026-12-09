import "server-only";

import { randomBytes } from "node:crypto";
import { z } from "zod";

import { Prisma } from "../../generated/prisma/client";
import { db } from "@/lib/db";

export const HOLD_MINUTES = 10;

export const reservationRequestSchema = z.object({
  performanceId: z.uuid(),
  performanceSeatIds: z.array(z.uuid()).min(1, "Select at least one seat.").max(10, "You can book up to 10 seats at once."),
  customer: z.object({
    displayName: z.string().trim().min(1, "Full name is required.").max(100),
    email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  }),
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

export async function createReservation(input: ReservationRequest) {
  const seatIds = [...new Set(input.performanceSeatIds)];

  try {
    return await db.$transaction(async (tx) => {
      // Upsert in SQL so two first-time bookings with the same email can't race on the unique index.
      const [customer] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO customers (id, display_name, email) VALUES (gen_random_uuid(), ${input.customer.displayName}, ${input.customer.email})
        ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
        RETURNING id::text`;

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
