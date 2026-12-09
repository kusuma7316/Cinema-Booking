
-- DropIndex
DROP INDEX "payments_reservation_id_idx";

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "idempotency_key" TEXT;

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "ticket_code" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "payments_reservation_id_idempotency_key_key" ON "payments"("reservation_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "reservations_ticket_code_key" ON "reservations"("ticket_code");

