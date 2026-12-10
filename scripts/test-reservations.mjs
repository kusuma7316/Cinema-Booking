// Reservation API checks. Needs the app running, seeded data and Mailpit (docker compose up -d):
//   npm run dev            (in one terminal)
//   npm run test:reservations [-- http://127.0.0.1:3000]
// Only touches customers with @example.test emails (and their sessions), and removes them at the start and end.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";

const baseUrl = process.argv[2] ?? "http://127.0.0.1:3000";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const performanceId = "00000000-0000-4000-8000-000000000204";
const otherPerformanceId = "00000000-0000-4000-8000-000000000201";

const PASSWORD = "correct-horse-battery";
const api = async (path, body, cookie) => {
  const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) }, body: JSON.stringify(body ?? {}) });
  return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
};
// Every booking needs a confirmed account; by default each call signs up a brand-new customer.
// Most tests confirm the email directly in the database; the email tests below follow the real emailed links.
const register = async (email = `${randomUUID()}@example.test`, displayName = "Test Customer") => {
  const result = await api("/api/auth/register", { displayName, email, password: PASSWORD, next: `/performances/${performanceId}` });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return { cookie: result.cookie, email };
};
const signUp = async (email) => {
  const account = await register(email);
  await query("UPDATE customers SET email_verified_at = now() WHERE email = $1", [account.email]);
  return account;
};

// Mailpit (docker compose) catches the app's email; its API lets the tests read it like an inbox.
const MAILPIT = process.env.MAILPIT_URL ?? "http://localhost:8025";
const inbox = async (to) => (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()).messages ?? [];
const latestEmail = async (to) => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const [message] = await inbox(to);
    if (message) return (await fetch(`${MAILPIT}/api/v1/message/${message.ID}`)).json();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no email arrived for ${to}`);
};
// Emailed links point at APP_URL; replay their path against the server under test.
const linkIn = (email, path) => {
  const match = email.Text.match(new RegExp(`https?://\\S+${path}\\?token=[^\\s]+`));
  assert.ok(match, `no ${path} link in "${email.Subject}"`);
  const url = new URL(match[0]);
  return { path: `${url.pathname}${url.search}`, token: url.searchParams.get("token") };
};
const post = async (body, cookie) => {
  cookie ??= (await signUp()).cookie;
  return { ...(await api("/api/reservations", body, cookie)), cookie };
};
const booking = (performanceSeatIds, { key = randomUUID() } = {}) => ({ performanceId, performanceSeatIds, idempotencyKey: key });
const pay = (reservation, outcome = "SUCCESS", idempotencyKey = randomUUID(), extra = {}) =>
  api("/api/payments", { reservationId: reservation.id, outcome, idempotencyKey, ...extra }, reservation.cookie);
const hold = async (seats, cookie) => {
  const result = await post(booking(seats), cookie);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return { ...result.body.data, cookie: result.cookie };
};
const page = async (path, cookie) => {
  const response = await fetch(`${baseUrl}${path}`, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: response.status, html: await response.text() };
};
const notFoundPage = ({ status, html }) => status === 404 || (html.includes("find that page") && html.includes("noindex"));
const query = async (sql, params) => (await pool.query(sql, params)).rows;
const freeSeats = async (count, perf = performanceId) => {
  const rows = await query("SELECT id FROM performance_seats WHERE performance_id = $1 AND status = 'AVAILABLE' ORDER BY id LIMIT $2", [perf, count]);
  assert.equal(rows.length, count, "not enough free seats, run npm run db:seed on a dev database");
  return rows.map((row) => row.id);
};
// Moves the test performance to now + offset (e.g. "-1 minute", "1 hour"), runs, then puts it back.
const withPerformanceAt = async (offset, run) => {
  const [{ starts_at: original }] = await query("SELECT starts_at FROM performances WHERE id = $1", [performanceId]);
  await query("UPDATE performances SET starts_at = now() + $2::interval WHERE id = $1", [performanceId, offset]);
  try {
    await run();
  } finally {
    await query("UPDATE performances SET starts_at = $2 WHERE id = $1", [performanceId, original]);
  }
};
const withPerformanceStarted = (run) => withPerformanceAt("-1 minute", run);
const confirmedBooking = async (seats) => {
  const reservation = await hold(seats ?? (await freeSeats(1)));
  assert.equal((await pay(reservation)).status, 200);
  return reservation;
};
const cancel = (reservation, cookie = reservation.cookie) => api(`/api/reservations/${reservation.id}/cancel`, {}, cookie);
const seatStatus = async (id) => (await query("SELECT status FROM performance_seats WHERE id = $1", [id]))[0].status;

async function cleanup() {
  await query(`UPDATE performance_seats SET status = 'AVAILABLE' WHERE status IN ('HELD', 'BOOKED') AND id IN (
    SELECT rs.performance_seat_id FROM reservation_seats rs JOIN reservations r ON r.id = rs.reservation_id JOIN customers c ON c.id = r.customer_id WHERE c.email LIKE '%@example.test')`);
  await query("DELETE FROM reservations WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE '%@example.test')");
  await query("DELETE FROM customers WHERE email LIKE '%@example.test'");
  await query("DELETE FROM login_attempts WHERE email LIKE '%@example.test'");
  await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent("to:example.test")}`, { method: "DELETE" }).catch(() => {});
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
    const { cookie } = await signUp();
    const results = await Promise.all([post(request, cookie), post(request, cookie), post(request, cookie)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 201]);
    assert.equal(new Set(results.map((r) => r.body.data.bookingReference)).size, 1);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM reservations WHERE idempotency_key = $1", [request.idempotencyKey]);
    assert.equal(count, 1);
  },
  async "failure mid-transaction rolls everything back"() {
    // The seat rows are locked first; a seat from another performance then fails the booking.
    const { cookie, email } = await signUp();
    const [seat] = await freeSeats(1);
    const [foreignSeat] = await freeSeats(1, otherPerformanceId);
    assert.equal((await post(booking([seat, foreignSeat]), cookie)).status, 400);
    assert.equal((await query("SELECT 1 FROM reservations r JOIN customers c ON c.id = r.customer_id WHERE c.email = $1", [email])).length, 0);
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
    const { status, body } = await pay(reservation);
    assert.equal(status, 200);
    assert.equal(body.data.paymentStatus, "SUCCEEDED");
    const [row] = await query("SELECT status, ticket_code FROM reservations WHERE id = $1", [reservation.id]);
    assert.equal(row.status, "CONFIRMED");
    assert.match(row.ticket_code, /^[0-9a-f]{32}$/);
    for (const seat of seats) assert.equal(await seatStatus(seat), "BOOKED");
    const confirmation = await page(`/reservations/confirmation/${reservation.id}`, reservation.cookie);
    assert.equal(confirmation.status, 200);
    assert.ok(confirmation.html.includes(reservation.bookingReference) && confirmation.html.includes(body.data.paymentReference));
    assert.ok(!confirmation.html.includes(row.ticket_code), "ticket code should only be inside the QR image");
  },
  async "failed payment keeps the hold, and a retry can succeed"() {
    const [seat] = await freeSeats(1);
    const reservation = await hold([seat]);
    const failedAttempt = await pay(reservation, "FAILURE");
    assert.equal(failedAttempt.body.data.paymentStatus, "FAILED");
    assert.equal((await query("SELECT status FROM reservations WHERE id = $1", [reservation.id]))[0].status, "PENDING_PAYMENT");
    assert.equal(await seatStatus(seat), "HELD");
    assert.equal((await pay(reservation)).body.data.paymentStatus, "SUCCEEDED");
    const payments = await query("SELECT status FROM payments WHERE reservation_id = $1 ORDER BY created_at", [reservation.id]);
    assert.deepEqual(payments.map((row) => row.status), ["FAILED", "SUCCEEDED"]);
    assert.equal(await seatStatus(seat), "BOOKED");
  },
  async "payment after the hold expires is rejected and seats are released"() {
    const [seat] = await freeSeats(1);
    const reservation = await hold([seat]);
    await query("UPDATE reservations SET expires_at = now() - interval '1 second' WHERE id = $1", [reservation.id]);
    assert.equal((await pay(reservation)).status, 409);
    assert.equal((await query("SELECT status FROM reservations WHERE id = $1", [reservation.id]))[0].status, "EXPIRED");
    assert.equal(await seatStatus(seat), "AVAILABLE");
  },
  async "payment after the show starts is rejected"() {
    const [seat] = await freeSeats(1);
    const reservation = await hold([seat]);
    await withPerformanceStarted(async () => assert.equal((await pay(reservation)).status, 409));
    assert.equal(await seatStatus(seat), "HELD");
  },
  async "repeated payment request is idempotent"() {
    const reservation = await hold(await freeSeats(1));
    const key = randomUUID();
    const first = await pay(reservation, "SUCCESS", key);
    const second = await pay(reservation, "SUCCESS", key);
    assert.deepEqual([first.status, second.status], [200, 200]);
    assert.equal(first.body.data.paymentReference, second.body.data.paymentReference);
  },
  async "double-click payment makes one successful payment"() {
    const reservation = await hold(await freeSeats(1));
    const key = randomUUID();
    const results = await Promise.all([pay(reservation, "SUCCESS", key), pay(reservation, "SUCCESS", key)]);
    assert.deepEqual(results.map((r) => r.body.data.paymentStatus), ["SUCCEEDED", "SUCCEEDED"]);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM payments WHERE reservation_id = $1 AND status = 'SUCCEEDED'", [reservation.id]);
    assert.equal(count, 1);
  },
  async "simultaneous payments: only one transition"() {
    const reservation = await hold(await freeSeats(1));
    const results = await Promise.all([pay(reservation), pay(reservation), pay(reservation, "FAILURE")]);
    const succeeded = results.filter((r) => r.body.data?.paymentStatus === "SUCCEEDED");
    assert.equal(succeeded.length, 1);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM payments WHERE reservation_id = $1 AND status = 'SUCCEEDED'", [reservation.id]);
    assert.equal(count, 1);
  },
  async "payment that can't complete leaves nothing half-done"() {
    const [a, b] = await freeSeats(2);
    const reservation = await hold([a, b]);
    await query("UPDATE performance_seats SET status = 'BLOCKED' WHERE id = $1", [b]);
    assert.equal((await pay(reservation)).status, 409);
    const [row] = await query("SELECT r.status, p.status AS payment FROM reservations r JOIN payments p ON p.reservation_id = r.id WHERE r.id = $1", [reservation.id]);
    assert.deepEqual(row, { status: "PENDING_PAYMENT", payment: "PENDING" });
    assert.equal(await seatStatus(a), "HELD");
    await query("UPDATE performance_seats SET status = 'HELD' WHERE id = $1", [b]);
  },
  async "amount sent by the browser is ignored"() {
    const reservation = await hold(await freeSeats(2));
    const { body } = await pay(reservation, "SUCCESS", randomUUID(), { amount: "0.01" });
    assert.equal(body.data.amount, reservation.total);
    const [{ amount }] = await query("SELECT amount::text FROM payments WHERE reservation_id = $1 AND status = 'SUCCEEDED'", [reservation.id]);
    assert.equal(amount, reservation.total);
  },
  async "unknown booking URLs are not found"() {
    const { cookie } = await signUp();
    assert.equal((await pay({ id: randomUUID(), cookie })).status, 404);
    for (const path of [`/reservations/payment/${randomUUID()}`, `/reservations/confirmation/${randomUUID()}`, "/reservations/payment/not-a-uuid"]) {
      // Pages stream, so Next.js may send 200 + noindex before notFound() runs; what matters is the not-found content.
      assert.ok(notFoundPage(await page(path, cookie)), path);
    }
  },
  async "unpaid booking never shows a confirmation"() {
    const reservation = await hold(await freeSeats(1));
    const { html } = await page(`/reservations/confirmation/${reservation.id}`, reservation.cookie);
    assert.ok(html.includes(`NEXT_REDIRECT;replace;/reservations/payment/${reservation.id}`), "should redirect to payment");
    assert.ok(!html.includes("Booking confirmed") && !html.includes(reservation.bookingReference));
  },
  async "two customers can never both pay for the same seat"() {
    const [seat] = await freeSeats(1);
    const first = await hold([seat]);
    await query("UPDATE reservations SET expires_at = now() - interval '1 second' WHERE id = $1", [first.id]);
    const second = await hold([seat]);
    const results = await Promise.all([pay(first), pay(second)]);
    assert.deepEqual(results.map((r) => r.status), [409, 200]);
    const [{ count }] = await query("SELECT count(*)::int AS count FROM reservation_seats rs JOIN reservations r ON r.id = rs.reservation_id WHERE rs.performance_seat_id = $1 AND r.status = 'CONFIRMED'", [seat]);
    assert.equal(count, 1);
  },

  // ---- Accounts and ownership ----
  async "booking and paying require sign-in"() {
    assert.equal((await api("/api/reservations", booking(await freeSeats(1)))).status, 401);
    assert.equal((await api("/api/payments", { reservationId: randomUUID(), outcome: "SUCCESS", idempotencyKey: randomUUID() })).status, 401);
    const { html } = await page(`/reservations/payment/${randomUUID()}`);
    assert.ok(html.includes("NEXT_REDIRECT") && html.includes("/login?next="), "signed-out payment page should send you to sign in");
  },
  async "registration is validated and emails are unique"() {
    assert.equal((await api("/api/auth/register", { displayName: "X", email: "not-an-email", password: PASSWORD })).status, 400);
    assert.equal((await api("/api/auth/register", { displayName: "X", email: `${randomUUID()}@example.test`, password: "short" })).status, 400);
    const { email } = await signUp();
    assert.equal((await api("/api/auth/register", { displayName: "X", email: email.toUpperCase(), password: PASSWORD })).status, 409);
  },
  async "a pre-accounts guest record can be claimed once"() {
    const email = `${randomUUID()}@example.test`;
    await query("INSERT INTO customers (id, display_name, email) VALUES (gen_random_uuid(), 'Old Guest', $1)", [email]);
    const claims = await Promise.all([1, 2].map(() => api("/api/auth/register", { displayName: "New Name", email, password: PASSWORD })));
    assert.deepEqual(claims.map((r) => r.status).sort(), [201, 409], "only one sign-up may claim the record");
    assert.equal((await query("SELECT count(*)::int AS n FROM customers WHERE email = $1", [email]))[0].n, 1);
  },
  async "passwords are stored only as salted hashes"() {
    const { email } = await signUp();
    const [{ password_hash: stored }] = await query("SELECT password_hash FROM customers WHERE email = $1", [email]);
    assert.match(stored, /^scrypt\$[\w-]+\$[\w-]+$/);
    assert.ok(!stored.includes(PASSWORD));
    const [{ token_hash: token }] = await query("SELECT s.token_hash FROM sessions s JOIN customers c ON c.id = s.customer_id WHERE c.email = $1", [email]);
    assert.match(token, /^[0-9a-f]{64}$/);
  },
  async "sign in, wrong password and sign out"() {
    const { email } = await signUp();
    const wrong = await api("/api/auth/login", { email, password: "not-the-password" });
    const unknown = await api("/api/auth/login", { email: `${randomUUID()}@example.test`, password: PASSWORD });
    assert.deepEqual([wrong.status, unknown.status], [401, 401]);
    assert.equal(wrong.body.error, unknown.body.error, "unknown email and wrong password must look identical");
    const login = await api("/api/auth/login", { email, password: PASSWORD });
    assert.equal(login.status, 200);
    const reservation = await hold(await freeSeats(1), login.cookie);
    await api("/api/auth/logout", {}, login.cookie);
    assert.equal((await pay(reservation)).status, 401, "a signed-out session must stop working");
  },
  async "another customer can't see, pay for or cancel my booking"() {
    const mine = await hold(await freeSeats(1));
    const { cookie: theirs } = await signUp();
    assert.equal((await pay({ id: mine.id, cookie: theirs })).status, 404);
    assert.equal((await api(`/api/reservations/${mine.id}/cancel`, {}, theirs)).status, 404);
    assert.ok(notFoundPage(await page(`/reservations/payment/${mine.id}`, theirs)));
    assert.ok(!(await page(`/reservations/payment/${mine.id}`, theirs)).html.includes(mine.bookingReference));
    assert.equal((await query("SELECT status FROM reservations WHERE id = $1", [mine.id]))[0].status, "PENDING_PAYMENT");
  },
  async "cancelling a hold releases the seats at once"() {
    const [seat] = await freeSeats(1);
    const reservation = await hold([seat]);
    assert.equal((await api(`/api/reservations/${reservation.id}/cancel`, {}, reservation.cookie)).status, 200);
    const [row] = await query("SELECT r.status, p.status AS payment FROM reservations r JOIN payments p ON p.reservation_id = r.id WHERE r.id = $1", [reservation.id]);
    assert.deepEqual(row, { status: "CANCELLED", payment: "FAILED" });
    assert.equal(await seatStatus(seat), "AVAILABLE");
    assert.equal((await pay(reservation)).status, 409, "a cancelled hold can't be paid");
    await hold([seat]); // someone else can take it straight away
  },
  async "live seat status shows other customers' holds"() {
    const [seat] = await freeSeats(1);
    await hold([seat]);
    const response = await fetch(`${baseUrl}/api/performances/${performanceId}/seats`);
    const { data } = await response.json();
    assert.equal(data.find((item) => item.id === seat).status, "HELD");
    assert.equal(response.headers.get("cache-control"), "no-store");
  },
  async "sign-in only redirects to same-site pages"() {
    const { cookie } = await signUp();
    for (const next of ["//evil.example/x", "https://evil.example", "/\\evil.example"]) {
      const { html } = await page(`/login?next=${encodeURIComponent(next)}`, cookie);
      // The page echoes its own URL in its payload, so check where the redirect actually goes.
      assert.match(html, /NEXT_REDIRECT;replace;\/productions;/, next);
    }
  },

  // ---- Email verification and password reset ----
  async "new accounts must confirm their email before booking"() {
    const { cookie } = await register();
    const result = await post(booking(await freeSeats(1)), cookie);
    assert.equal(result.status, 403);
    assert.match(result.body.error, /confirm your email/i);
    assert.equal((await api("/api/payments", { reservationId: randomUUID(), outcome: "SUCCESS", idempotencyKey: randomUUID() }, cookie)).status, 403);
  },
  async "the emailed link confirms the account, once"() {
    const { cookie, email } = await register();
    const message = await latestEmail(email);
    assert.equal(message.Subject, "Confirm your email address");
    const link = linkIn(message, "/verify-email");
    assert.ok(link.path.includes(`next=${encodeURIComponent(`/performances/${performanceId}`)}`), "link should bring you back to where you were");
    assert.ok((await page(link.path, cookie)).html.includes("Email confirmed"));
    assert.equal((await query("SELECT email_verified_at IS NOT NULL AS v FROM customers WHERE email = $1", [email]))[0].v, true);
    assert.equal((await post(booking(await freeSeats(1)), cookie)).status, 201);
    assert.ok((await page(link.path)).html.includes("This link has expired"), "a used link must not work again");
  },
  async "verification resends are throttled"() {
    const { cookie } = await register();
    assert.equal((await api("/api/auth/resend-verification", {}, cookie)).status, 429);
  },
  async "email tokens are stored only as hashes"() {
    const { email } = await register();
    const { token } = linkIn(await latestEmail(email), "/verify-email");
    const rows = await query("SELECT t.token_hash FROM auth_tokens t JOIN customers c ON c.id = t.customer_id WHERE c.email = $1", [email]);
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].token_hash, token);
    assert.equal(rows[0].token_hash, createHash("sha256").update(token).digest("hex"));
  },
  async "names are escaped in email HTML"() {
    const email = `${randomUUID()}@example.test`;
    await register(email, "<img src=x onerror=alert(1)>");
    const message = await latestEmail(email);
    assert.ok(!message.HTML.includes("<img src=x"), "user-supplied name must not become HTML");
  },
  async "forgot password answers the same for unknown emails"() {
    const { email } = await signUp();
    const unknown = `${randomUUID()}@example.test`;
    const [known, missing] = await Promise.all([api("/api/auth/forgot-password", { email }), api("/api/auth/forgot-password", { email: unknown })]);
    assert.deepEqual([known.status, missing.status], [200, 200]);
    assert.deepEqual(known.body, missing.body);
    assert.equal((await latestEmail(email)).Subject, "Reset your password");
    assert.equal((await inbox(unknown)).length, 0);
  },
  async "reset link changes the password once and signs out everywhere"() {
    const { cookie: firstDevice, email } = await signUp();
    const secondDevice = (await api("/api/auth/login", { email, password: PASSWORD })).cookie;
    await api("/api/auth/forgot-password", { email });
    const link = linkIn(await latestEmail(email), "/reset-password");
    assert.ok((await page(link.path)).html.includes("Choose a new password"));

    const reset = await api("/api/auth/reset-password", { token: link.token, password: "a-brand-new-password" });
    assert.equal(reset.status, 200);
    for (const old of [firstDevice, secondDevice]) assert.equal((await post(booking(await freeSeats(1)), old)).status, 401, "old sessions must end");
    assert.equal((await post(booking(await freeSeats(1)), reset.cookie)).status, 201, "the resetting browser is signed in");
    assert.equal((await api("/api/auth/login", { email, password: PASSWORD })).status, 401);
    assert.equal((await api("/api/auth/login", { email, password: "a-brand-new-password" })).status, 200);

    assert.equal((await api("/api/auth/reset-password", { token: link.token, password: "another-password-1" })).status, 400, "a link works once");
    assert.ok((await page(link.path)).html.includes("This link has expired"));
  },
  async "expired reset links are refused"() {
    const { email } = await signUp();
    await api("/api/auth/forgot-password", { email });
    const { token } = linkIn(await latestEmail(email), "/reset-password");
    await query("UPDATE auth_tokens SET expires_at = now() - interval '1 second' WHERE customer_id = (SELECT id FROM customers WHERE email = $1)", [email]);
    assert.equal((await api("/api/auth/reset-password", { token, password: "a-brand-new-password" })).status, 400);
    assert.equal((await api("/api/auth/login", { email, password: PASSWORD })).status, 200, "password unchanged");
  },
  async "reset requests are throttled per account"() {
    const { email } = await signUp();
    await api("/api/auth/forgot-password", { email });
    await api("/api/auth/forgot-password", { email });
    await latestEmail(email);
    assert.equal((await inbox(email)).filter((m) => m.Subject === "Reset your password").length, 1);
  },
  async "a claimed guest record shows no bookings until the email is confirmed"() {
    const email = `${randomUUID()}@example.test`;
    await query("INSERT INTO customers (id, display_name, email) VALUES (gen_random_uuid(), 'Old Guest', $1)", [email]);
    const { cookie } = await register(email);
    const { html } = await page("/account", cookie);
    assert.ok(html.includes("NEXT_REDIRECT") && html.includes("/verify-email"), "unconfirmed claimers are sent to confirm first");
  },

  // ---- Booking history, cancellation and refunds ----
  async "cancelling a paid booking refunds it and frees the seats"() {
    const seats = await freeSeats(2);
    const booking = await confirmedBooking(seats);
    const result = await cancel(booking);
    assert.equal(result.status, 200);
    assert.match(result.body.data.refundReference, /^RF-[0-9A-F]{8}$/);
    assert.equal(result.body.data.refundAmount, booking.total);
    const [row] = await query("SELECT r.status, r.cancelled_at IS NOT NULL AS stamped, r.ticket_code, p.status AS payment, p.refund_reference FROM reservations r JOIN payments p ON p.reservation_id = r.id AND p.status IN ('SUCCEEDED', 'REFUNDED') WHERE r.id = $1", [booking.id]);
    assert.deepEqual(row, { status: "CANCELLED", stamped: true, ticket_code: null, payment: "REFUNDED", refund_reference: result.body.data.refundReference });
    for (const seat of seats) assert.equal(await seatStatus(seat), "AVAILABLE");
    await hold(seats); // back on sale for someone else
  },
  async "repeated and simultaneous cancellations refund only once"() {
    const booking = await confirmedBooking();
    const results = await Promise.all([cancel(booking), cancel(booking), cancel(booking)]);
    assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
    assert.equal(new Set(results.map((r) => r.body.data.refundReference)).size, 1, "everyone sees the same single refund");
    assert.equal((await cancel(booking)).body.data.refundReference, results[0].body.data.refundReference);
    const [{ n }] = await query("SELECT count(*)::int AS n FROM payments WHERE reservation_id = $1 AND status = 'REFUNDED'", [booking.id]);
    assert.equal(n, 1);
  },
  async "online cancellation closes 2 hours before the show"() {
    const [seat] = await freeSeats(1);
    const booking = await confirmedBooking([seat]);
    await withPerformanceAt("1 hour 59 minutes", async () => {
      const result = await cancel(booking);
      assert.equal(result.status, 409);
      assert.match(result.body.error, /2 hours/);
    });
    assert.equal((await query("SELECT status FROM reservations WHERE id = $1", [booking.id]))[0].status, "CONFIRMED", "nothing changed");
    assert.equal(await seatStatus(seat), "BOOKED");
    await withPerformanceAt("2 hours 5 minutes", async () => assert.equal((await cancel(booking)).status, 200));
  },
  async "PDF tickets: owner only, confirmed only"() {
    const booking = await confirmedBooking();
    const owner = await fetch(`${baseUrl}/api/reservations/${booking.id}/ticket`, { headers: { Cookie: booking.cookie } });
    assert.equal(owner.status, 200);
    assert.equal(owner.headers.get("content-type"), "application/pdf");
    assert.match(owner.headers.get("content-disposition"), new RegExp(`ticket-${booking.bookingReference}\\.pdf`));
    assert.equal(Buffer.from(await owner.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    const { cookie: stranger } = await signUp();
    assert.equal((await fetch(`${baseUrl}/api/reservations/${booking.id}/ticket`, { headers: { Cookie: stranger } })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/reservations/${booking.id}/ticket`)).status, 401);
    const unpaid = await hold(await freeSeats(1));
    assert.equal((await fetch(`${baseUrl}/api/reservations/${unpaid.id}/ticket`, { headers: { Cookie: unpaid.cookie } })).status, 404);
  },
  async "a cancelled booking's ticket stops working"() {
    const booking = await confirmedBooking();
    await cancel(booking);
    assert.equal((await fetch(`${baseUrl}/api/reservations/${booking.id}/ticket`, { headers: { Cookie: booking.cookie } })).status, 404);
    assert.ok(notFoundPage(await page(`/reservations/confirmation/${booking.id}`, booking.cookie)));
  },
  async "booking history groups, filters and searches"() {
    const { cookie } = await signUp();
    const strangers = await confirmedBooking(); // another customer's booking, which must never show up here
    const mine = async () => hold(await freeSeats(1), cookie);
    const confirmed = await mine();
    assert.equal((await pay(confirmed)).status, 200);
    const pending = await mine();
    const cancelled = await mine();
    await cancel(cancelled);
    const expired = await mine();
    await query("UPDATE reservations SET expires_at = now() - interval '1 second' WHERE id = $1", [expired.id]);
    const refs = { upcoming: confirmed, pending, cancelled, expired };
    for (const [status, booking] of Object.entries(refs)) {
      const { html } = await page(`/account?status=${status}`, cookie);
      for (const other of Object.values(refs)) {
        assert.equal(html.includes(other.bookingReference), other === booking, `${other.bookingReference} under ${status}`);
      }
    }
    await withPerformanceStarted(async () => assert.ok((await page("/account?status=past", cookie)).html.includes(confirmed.bookingReference)));
    const search = await page(`/account?q=${pending.bookingReference.toLowerCase()}`, cookie);
    assert.ok(search.html.includes(pending.bookingReference) && !search.html.includes(confirmed.bookingReference));
    assert.ok(!(await page("/account", cookie)).html.includes(strangers.bookingReference), "only my own bookings are listed");
    const details = await page(`/account/bookings/${cancelled.id}`, cookie);
    assert.ok(details.html.includes("Booking cancelled"));
    assert.ok(notFoundPage(await page(`/account/bookings/${confirmed.id}`, strangers.cookie)), "someone else's booking details are hidden");
  },

  // ---- Sign-in attempt limits ----
  async "sign-in locks after 5 failures, even for the right password"() {
    const { email } = await signUp();
    for (let i = 0; i < 5; i += 1) assert.equal((await api("/api/auth/login", { email, password: `wrong-${i}` })).status, 401);
    const locked = await api("/api/auth/login", { email, password: PASSWORD });
    assert.equal(locked.status, 429);
    assert.match(locked.body.error, /Too many sign-in attempts/);
    const unknown = `${randomUUID()}@example.test`;
    for (let i = 0; i < 5; i += 1) await api("/api/auth/login", { email: unknown, password: `wrong-${i}` });
    const lockedUnknown = await api("/api/auth/login", { email: unknown, password: PASSWORD });
    assert.deepEqual([lockedUnknown.status, lockedUnknown.body], [429, locked.body], "unknown emails lock identically");
    await query("UPDATE login_attempts SET created_at = now() - interval '16 minutes' WHERE email = $1", [email]);
    assert.equal((await api("/api/auth/login", { email, password: PASSWORD })).status, 200, "the lock lifts after 15 minutes");
  },
  async "the per-address limit applies to known addresses only"() {
    // 50 failures from one address lock it; with no address header nobody shares a bucket.
    const ip = `203.0.113.${Math.floor(Math.random() * 250)}`;
    const login = (body, headers = {}) => fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
    await query("INSERT INTO login_attempts (id, email, ip) SELECT gen_random_uuid(), 'flood-' || g || '@example.test', $1 FROM generate_series(1, 50) g", [ip]);
    const { email } = await signUp();
    assert.equal((await login({ email, password: PASSWORD }, { "X-Forwarded-For": ip })).status, 429, "a flooded address is locked");
    assert.equal((await login({ email, password: PASSWORD }, { "X-Forwarded-For": "198.51.100.7" })).status, 200, "other addresses are unaffected");
    await query("INSERT INTO login_attempts (id, email, ip) SELECT gen_random_uuid(), 'flood-u' || g || '@example.test', 'unknown' FROM generate_series(1, 60) g");
    assert.equal((await login({ email, password: PASSWORD })).status, 200, "no shared 'unknown' bucket");
  },
  async "a successful sign-in resets the failure count"() {
    const { email } = await signUp();
    for (let i = 0; i < 4; i += 1) await api("/api/auth/login", { email, password: "wrong-password" });
    assert.equal((await api("/api/auth/login", { email, password: PASSWORD })).status, 200);
    for (let i = 0; i < 4; i += 1) await api("/api/auth/login", { email, password: "wrong-password" });
    assert.equal((await api("/api/auth/login", { email, password: PASSWORD })).status, 200);
  },
  async "a password reset lifts a sign-in lockout"() {
    const { email } = await signUp();
    for (let i = 0; i < 5; i += 1) await api("/api/auth/login", { email, password: "wrong-password" });
    assert.equal((await api("/api/auth/login", { email, password: PASSWORD })).status, 429);
    await api("/api/auth/forgot-password", { email });
    const { token } = linkIn(await latestEmail(email), "/reset-password");
    assert.equal((await api("/api/auth/reset-password", { token, password: "a-brand-new-password" })).status, 200);
    assert.equal((await api("/api/auth/login", { email, password: "a-brand-new-password" })).status, 200);
  },

  // ---- Security audit (Step 8) ----
  async "security headers are sent and the framework isn't advertised"() {
    for (const path of ["/productions", `/api/performances/${performanceId}/seats`]) {
      const response = await fetch(`${baseUrl}${path}`);
      const csp = response.headers.get("content-security-policy") ?? "";
      for (const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) {
        assert.ok(csp.includes(directive), `${path}: CSP missing ${directive}`);
      }
      assert.equal(response.headers.get("x-content-type-options"), "nosniff", path);
      assert.equal(response.headers.get("x-frame-options"), "DENY", path);
      assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin", path);
      assert.ok(response.headers.get("permissions-policy")?.includes("camera=()"), path);
      assert.equal(response.headers.get("x-powered-by"), null, path);
    }
  },
  async "API writes from another website are refused"() {
    const { email } = await signUp();
    const from = (origin) => fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ email, password: PASSWORD }) });
    const evil = await from("https://evil.example");
    assert.equal(evil.status, 403);
    assert.equal(evil.headers.get("set-cookie"), null, "no session is created");
    assert.equal((await from(new URL(baseUrl).origin)).status, 200, "same-site requests still work");
  },
  async "one customer can't hold more than 10 seats at once"() {
    const { cookie } = await signUp();
    const seats = await freeSeats(11);
    assert.equal((await post(booking(seats.slice(0, 6)), cookie)).status, 201);
    assert.equal((await post(booking(seats.slice(6, 10)), cookie)).status, 201);
    const extra = await post(booking(seats.slice(10)), cookie);
    assert.equal(extra.status, 429);
    assert.match(extra.body.error, /already have seats on hold/);
    assert.equal(await seatStatus(seats[10]), "AVAILABLE");
  },
  async "the database itself refuses double bookings and negative money"() {
    const [seat] = await freeSeats(1);
    const held = await hold([seat]);
    const sqlError = async (text, params) => {
      try { await query(text, params); return null; } catch (error) { return error.code; }
    };
    // A second active booking row for the same seat (bypassing the application) is rejected: unique violation.
    const other = await hold(await freeSeats(1)); // someone else's booking for a different seat
    assert.equal(await sqlError("INSERT INTO reservation_seats (id, reservation_id, performance_seat_id, unit_price) VALUES (gen_random_uuid(), $1, $2, 10)", [other.id, seat]), "23505");
    // A second pending or settled payment for one booking is rejected too.
    assert.equal(await sqlError("INSERT INTO payments (id, reservation_id, amount, reference, updated_at) VALUES (gen_random_uuid(), $1, 1, $2, now())", [held.id, `PAY-${randomUUID()}`]), "23505");
    // Negative money is a check violation.
    assert.equal(await sqlError("UPDATE performance_seats SET unit_price = -1 WHERE id = $1", [seat]), "23514");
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
