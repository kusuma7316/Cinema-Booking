// Reservation API checks. Needs the app running and seeded data:
//   npm run dev            (in one terminal)
//   npm run test:reservations [-- http://127.0.0.1:3000]
// Only touches customers with @example.test emails, and removes them at the start and end.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

const baseUrl = process.argv[2] ?? "http://127.0.0.1:3000";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const performanceId = "00000000-0000-4000-8000-000000000204";
const otherPerformanceId = "00000000-0000-4000-8000-000000000201";

const post = async (body) => {
  const response = await fetch(`${baseUrl}/api/reservations`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
};
const booking = (performanceSeatIds, { email = `${randomUUID()}@example.test`, key = randomUUID() } = {}) => ({
  performanceId, performanceSeatIds, customer: { displayName: "Test Customer", email }, idempotencyKey: key,
});
const pay = async (reservationId, outcome = "SUCCESS", idempotencyKey = randomUUID(), extra = {}) => {
  const response = await fetch(`${baseUrl}/api/payments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reservationId, outcome, idempotencyKey, ...extra }) });
  return { status: response.status, body: await response.json() };
};
const hold = async (seats) => {
  const { status, body } = await post(booking(seats));
  assert.equal(status, 201);
  return body.data;
};
const page = async (path) => {
  const response = await fetch(`${baseUrl}${path}`);
  return { status: response.status, html: await response.text() };
};
const query = async (sql, params) => (await pool.query(sql, params)).rows;
const freeSeats = async (count, perf = performanceId) => {
  const rows = await query("SELECT id FROM performance_seats WHERE performance_id = $1 AND status = 'AVAILABLE' ORDER BY id LIMIT $2", [perf, count]);
  assert.equal(rows.length, count, "not enough free seats, run npm run db:seed on a dev database");
  return rows.map((row) => row.id);
};
// Moves the test performance one minute into the past, then puts it back.
const withPerformanceStarted = async (run) => {
  const [{ starts_at: original }] = await query("SELECT starts_at FROM performances WHERE id = $1", [performanceId]);
  await query("UPDATE performances SET starts_at = now() - interval '1 minute' WHERE id = $1", [performanceId]);
  try {
    await run();
  } finally {
    await query("UPDATE performances SET starts_at = $2 WHERE id = $1", [performanceId, original]);
  }
};
const seatStatus = async (id) => (await query("SELECT status FROM performance_seats WHERE id = $1", [id]))[0].status;

async function cleanup() {
  await query(`UPDATE performance_seats SET status = 'AVAILABLE' WHERE status IN ('HELD', 'BOOKED') AND id IN (
    SELECT rs.performance_seat_id FROM reservation_seats rs JOIN reservations r ON r.id = rs.reservation_id JOIN customers c ON c.id = r.customer_id WHERE c.email LIKE '%@example.test')`);
  await query("DELETE FROM reservations WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE '%@example.test')");
  await query("DELETE FROM customers WHERE email LIKE '%@example.test'");
}

const tests = {
  async "valid reservation is created with database prices"() {
    const seats = await freeSeats(2);
    const { status, body } = await post(booking(seats));
    assert.equal(status, 201);
    assert.match(body.data.bookingReference, /^KB-[0-9A-F]{8}$/);
    assert.equal(body.data.status, "PENDING_PAYMENT");
    const [{ sum }] = await query("SELECT sum(unit_price)::text AS sum FROM performance_seats WHERE id = ANY($1::uuid[])", [seats]);
    assert.equal(body.data.total, sum);
    const [payment] = await query("SELECT p.amount::text, p.status FROM payments p JOIN reservations r ON r.id = p.reservation_id WHERE r.booking_reference = $1", [body.data.bookingReference]);
    assert.deepEqual(payment, { amount: sum, status: "PENDING" });
    for (const seat of seats) assert.equal(await seatStatus(seat), "HELD");
  },
  async "performance that has started is rejected"() {
    const [seat] = await freeSeats(1);
    await withPerformanceStarted(async () => assert.equal((await post(booking([seat]))).status, 409));
    assert.equal(await seatStatus(seat), "AVAILABLE");
  },
  async "invalid email is rejected"() {
    const { status } = await post(booking(await freeSeats(1), { email: "not-an-email" }));
    assert.equal(status, 400);
  },
  async "no seats is rejected"() {
    assert.equal((await post(booking([]))).status, 400);
  },
  async "invalid seat ids are rejected"() {
    assert.equal((await post(booking(["not-a-uuid"]))).status, 400);
    assert.equal((await post(booking([randomUUID()]))).status, 400);
  },
  async "already held seat is rejected"() {
    const [seat] = await freeSeats(1);
    assert.equal((await post(booking([seat]))).status, 201);
    assert.equal((await post(booking([seat]))).status, 409);
  },
  async "already booked seat is rejected"() {
    const [seat] = await freeSeats(1);
    await query("UPDATE performance_seats SET status = 'BOOKED' WHERE id = $1", [seat]);
    try {
      assert.equal((await post(booking([seat]))).status, 409);
    } finally {
      await query("UPDATE performance_seats SET status = 'AVAILABLE' WHERE id = $1", [seat]);
    }
  },
  async "two customers, same seat: one succeeds"() {
    const [seat] = await freeSeats(1);
    const statuses = (await Promise.all([post(booking([seat])), post(booking([seat]))])).map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409]);
  },
  async "five customers, same seat: one succeeds"() {
    const [seat] = await freeSeats(1);
    const statuses = (await Promise.all(Array.from({ length: 5 }, () => post(booking([seat]))))).map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409, 409, 409]);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM reservation_seats WHERE performance_seat_id = $1 AND status = 'ACTIVE'", [seat]);
    assert.equal(count, 1);
  },
  async "overlapping seat sets don't deadlock"() {
    const [a, b, c] = await freeSeats(3);
    const statuses = (await Promise.all([post(booking([a, b])), post(booking([c, b])), post(booking([b, a]))])).map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409]);
  },
  async "duplicate request creates no duplicate reservation"() {
    const request = booking(await freeSeats(2));
    const results = await Promise.all([post(request), post(request), post(request)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 201]);
    assert.equal(new Set(results.map((r) => r.body.data.bookingReference)).size, 1);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM reservations WHERE idempotency_key = $1", [request.idempotencyKey]);
    assert.equal(count, 1);
  },
  async "failure mid-transaction rolls everything back"() {
    // The customer row is written first; a seat from another performance then fails the booking.
    const email = `${randomUUID()}@example.test`;
    const [seat] = await freeSeats(1);
    const [foreignSeat] = await freeSeats(1, otherPerformanceId);
    assert.equal((await post(booking([seat, foreignSeat], { email }))).status, 400);
    assert.equal((await query("SELECT 1 FROM customers WHERE email = $1", [email])).length, 0);
    assert.equal(await seatStatus(seat), "AVAILABLE");
  },
  async "expired hold is released and the seat can be booked again"() {
    const [seat] = await freeSeats(1);
    const first = await post(booking([seat]));
    await query("UPDATE reservations SET expires_at = now() - interval '1 minute' WHERE booking_reference = $1", [first.body.data.bookingReference]);
    assert.equal((await post(booking([seat]))).status, 201);
    const [old] = await query("SELECT r.status, p.status AS payment FROM reservations r JOIN payments p ON p.reservation_id = r.id WHERE r.booking_reference = $1", [first.body.data.bookingReference]);
    assert.deepEqual(old, { status: "EXPIRED", payment: "FAILED" });
  },

  // ---- Step 3: mock payment ----
  async "successful payment confirms the booking"() {
    const seats = await freeSeats(2);
    const reservation = await hold(seats);
    const { status, body } = await pay(reservation.id);
    assert.equal(status, 200);
    assert.equal(body.data.paymentStatus, "SUCCEEDED");
    const [row] = await query("SELECT status, ticket_code FROM reservations WHERE id = $1", [reservation.id]);
    assert.equal(row.status, "CONFIRMED");
    assert.match(row.ticket_code, /^[0-9a-f]{32}$/);
    for (const seat of seats) assert.equal(await seatStatus(seat), "BOOKED");
    const confirmation = await page(`/reservations/confirmation/${reservation.id}`);
    assert.equal(confirmation.status, 200);
    assert.ok(confirmation.html.includes(reservation.bookingReference) && confirmation.html.includes(body.data.paymentReference));
    assert.ok(!confirmation.html.includes(row.ticket_code), "ticket code should only be inside the QR image");
  },
  async "failed payment keeps the hold, and a retry can succeed"() {
    const [seat] = await freeSeats(1);
    const reservation = await hold([seat]);
    const failedAttempt = await pay(reservation.id, "FAILURE");
    assert.equal(failedAttempt.body.data.paymentStatus, "FAILED");
    assert.equal((await query("SELECT status FROM reservations WHERE id = $1", [reservation.id]))[0].status, "PENDING_PAYMENT");
    assert.equal(await seatStatus(seat), "HELD");
    assert.equal((await pay(reservation.id)).body.data.paymentStatus, "SUCCEEDED");
    const payments = await query("SELECT status FROM payments WHERE reservation_id = $1 ORDER BY created_at", [reservation.id]);
    assert.deepEqual(payments.map((row) => row.status), ["FAILED", "SUCCEEDED"]);
    assert.equal(await seatStatus(seat), "BOOKED");
  },
  async "payment after the hold expires is rejected and seats are released"() {
    const [seat] = await freeSeats(1);
    const reservation = await hold([seat]);
    await query("UPDATE reservations SET expires_at = now() - interval '1 second' WHERE id = $1", [reservation.id]);
    assert.equal((await pay(reservation.id)).status, 409);
    assert.equal((await query("SELECT status FROM reservations WHERE id = $1", [reservation.id]))[0].status, "EXPIRED");
    assert.equal(await seatStatus(seat), "AVAILABLE");
  },
  async "payment after the show starts is rejected"() {
    const [seat] = await freeSeats(1);
    const reservation = await hold([seat]);
    await withPerformanceStarted(async () => assert.equal((await pay(reservation.id)).status, 409));
    assert.equal(await seatStatus(seat), "HELD");
  },
  async "repeated payment request is idempotent"() {
    const reservation = await hold(await freeSeats(1));
    const key = randomUUID();
    const first = await pay(reservation.id, "SUCCESS", key);
    const second = await pay(reservation.id, "SUCCESS", key);
    assert.deepEqual([first.status, second.status], [200, 200]);
    assert.equal(first.body.data.paymentReference, second.body.data.paymentReference);
  },
  async "double-click payment makes one successful payment"() {
    const reservation = await hold(await freeSeats(1));
    const key = randomUUID();
    const results = await Promise.all([pay(reservation.id, "SUCCESS", key), pay(reservation.id, "SUCCESS", key)]);
    assert.deepEqual(results.map((r) => r.body.data.paymentStatus), ["SUCCEEDED", "SUCCEEDED"]);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM payments WHERE reservation_id = $1 AND status = 'SUCCEEDED'", [reservation.id]);
    assert.equal(count, 1);
  },
  async "simultaneous payments: only one transition"() {
    const reservation = await hold(await freeSeats(1));
    const results = await Promise.all([pay(reservation.id), pay(reservation.id), pay(reservation.id, "FAILURE")]);
    const succeeded = results.filter((r) => r.body.data?.paymentStatus === "SUCCEEDED");
    assert.equal(succeeded.length, 1);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM payments WHERE reservation_id = $1 AND status = 'SUCCEEDED'", [reservation.id]);
    assert.equal(count, 1);
  },
  async "payment that can't complete leaves nothing half-done"() {
    const [a, b] = await freeSeats(2);
    const reservation = await hold([a, b]);
    await query("UPDATE performance_seats SET status = 'BLOCKED' WHERE id = $1", [b]);
    assert.equal((await pay(reservation.id)).status, 409);
    const [row] = await query("SELECT r.status, p.status AS payment FROM reservations r JOIN payments p ON p.reservation_id = r.id WHERE r.id = $1", [reservation.id]);
    assert.deepEqual(row, { status: "PENDING_PAYMENT", payment: "PENDING" });
    assert.equal(await seatStatus(a), "HELD");
    await query("UPDATE performance_seats SET status = 'HELD' WHERE id = $1", [b]);
  },
  async "amount sent by the browser is ignored"() {
    const reservation = await hold(await freeSeats(2));
    const { body } = await pay(reservation.id, "SUCCESS", randomUUID(), { amount: "0.01" });
    assert.equal(body.data.amount, reservation.total);
    const [{ amount }] = await query("SELECT amount::text FROM payments WHERE reservation_id = $1 AND status = 'SUCCEEDED'", [reservation.id]);
    assert.equal(amount, reservation.total);
  },
  async "unknown booking URLs are not found"() {
    assert.equal((await pay(randomUUID())).status, 404);
    for (const path of [`/reservations/payment/${randomUUID()}`, `/reservations/confirmation/${randomUUID()}`, "/reservations/payment/not-a-uuid"]) {
      // Pages stream, so Next.js may send 200 + noindex before notFound() runs; what matters is the not-found content.
      const { status, html } = await page(path);
      assert.ok(status === 404 || (html.includes("This page could not be found") && html.includes("noindex")), path);
    }
  },
  async "unpaid booking never shows a confirmation"() {
    const reservation = await hold(await freeSeats(1));
    const { html } = await page(`/reservations/confirmation/${reservation.id}`);
    assert.ok(html.includes(`NEXT_REDIRECT;replace;/reservations/payment/${reservation.id}`), "should redirect to payment");
    assert.ok(!html.includes("Payment successful") && !html.includes(reservation.bookingReference));
  },
  async "two customers can never both pay for the same seat"() {
    const [seat] = await freeSeats(1);
    const first = await hold([seat]);
    await query("UPDATE reservations SET expires_at = now() - interval '1 second' WHERE id = $1", [first.id]);
    const second = await hold([seat]);
    const results = await Promise.all([pay(first.id), pay(second.id)]);
    assert.deepEqual(results.map((r) => r.status), [409, 200]);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM reservation_seats rs JOIN reservations r ON r.id = rs.reservation_id WHERE rs.performance_seat_id = $1 AND r.status = 'CONFIRMED'", [seat]);
    assert.equal(count, 1);
  },
};

let failed = 0;
try {
  await cleanup();
  for (const [name, run] of Object.entries(tests)) {
    try {
      await run();
      console.log(`  ✓ ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`  ✗ ${name}\n    ${error.message.split("\n").join("\n    ")}`);
    }
  }
} finally {
  await cleanup();
  await pool.end();
}
console.log(failed ? `\n${failed} failed` : "\nAll reservation checks passed");
process.exitCode = failed ? 1 : 0;
