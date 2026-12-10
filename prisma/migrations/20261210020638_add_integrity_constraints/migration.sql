
-- CreateIndex
CREATE INDEX "login_attempts_created_at_idx" ON "login_attempts"("created_at");

-- CreateIndex
CREATE INDEX "reservation_seats_performance_seat_id_idx" ON "reservation_seats"("performance_seat_id");

-- Business rules as database guarantees (hand-written: Prisma can't express partial indexes or CHECKs).
-- The application already enforces all of these with row locks; these make a bug or a manual edit fail loudly.

-- A seat can be in only one active booking at a time.
CREATE UNIQUE INDEX "one_active_booking_per_seat" ON "reservation_seats" ("performance_seat_id") WHERE "status" = 'ACTIVE';

-- A booking has at most one open payment attempt, and is paid (or refunded) at most once.
CREATE UNIQUE INDEX "one_pending_payment_per_reservation" ON "payments" ("reservation_id") WHERE "status" = 'PENDING';
CREATE UNIQUE INDEX "one_settled_payment_per_reservation" ON "payments" ("reservation_id") WHERE "status" IN ('SUCCEEDED', 'REFUNDED');

-- Money is never negative, and a performance ends after it starts.
ALTER TABLE "performance_seats" ADD CONSTRAINT "performance_seats_unit_price_not_negative" CHECK ("unit_price" >= 0);
ALTER TABLE "reservation_seats" ADD CONSTRAINT "reservation_seats_unit_price_not_negative" CHECK ("unit_price" >= 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_not_negative" CHECK ("amount" >= 0);
ALTER TABLE "performances" ADD CONSTRAINT "performances_ends_after_start" CHECK ("ends_at" > "starts_at");
ALTER TABLE "auditoriums" ADD CONSTRAINT "auditoriums_capacity_positive" CHECK ("capacity" > 0);
