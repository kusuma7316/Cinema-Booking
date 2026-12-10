// Performance benchmark. Needs the app running (production build), seeded data and Docker:
//   npm run build && npx next start -p 3123      (in one terminal)
//   npm run benchmark -- http://127.0.0.1:3123
// The server must use Mailpit, not Resend (SMTP_URL=smtp://localhost:1025): every customer created gets a confirmation email.
// Creates @example.test customers and removes them (and their bookings) at the end. Prints Markdown tables.
import { randomUUID } from "node:crypto";
import pg from "pg";

const baseUrl = process.argv[2] ?? "http://127.0.0.1:3000";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const query = async (sql, params) => (await pool.query(sql, params)).rows;
const PERF = "00000000-0000-4000-8000-000000000201"; // The Last Matinee
const PRODUCTION = "00000000-0000-4000-8000-000000000101";
const SAMPLES = 30;

const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.ceil((p / 100) * values.length) - 1)];
const ms = (n) => `${n.toFixed(1)} ms`;
const timed = async (fn) => {
  const start = performance.now();
  const result = await fn();
  return { result, ms: performance.now() - start };
};

async function customer() {
  const email = `bench-${randomUUID()}@example.test`;
  const response = await fetch(`${baseUrl}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName: "Benchmark", email, password: "correct-horse-battery" }) });
  if (response.status !== 201) throw new Error(`register failed: ${response.status}`);
  await query("UPDATE customers SET email_verified_at = now() WHERE email = $1", [email]);
  return response.headers.get("set-cookie").split(";")[0];
}
const post = (path, body, cookie) => fetch(`${baseUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) });
const freeSeats = async (count) => (await query("SELECT id FROM performance_seats WHERE performance_id = $1 AND status = 'AVAILABLE' ORDER BY id LIMIT $2", [PERF, count])).map((r) => r.id);

async function cleanup() {
  await query(`UPDATE performance_seats SET status = 'AVAILABLE' WHERE status IN ('HELD', 'BOOKED') AND id IN (
    SELECT rs.performance_seat_id FROM reservation_seats rs JOIN reservations r ON r.id = rs.reservation_id JOIN customers c ON c.id = r.customer_id WHERE c.email LIKE 'bench-%@example.test')`);
  await query("DELETE FROM reservations WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE 'bench-%@example.test')");
  await query("DELETE FROM customers WHERE email LIKE 'bench-%@example.test'");
}

async function latency(label, request) {
  await request(); // warm-up (first render compiles caches)
  const times = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    // Timed until the whole body has arrived: pages stream, so headers alone would flatter them.
    const { result, ms: t } = await timed(async () => {
      const response = await request();
      await response.arrayBuffer();
      return response;
    });
    if (!result.ok) throw new Error(`${label}: HTTP ${result.status}`);
    times.push(t);
  }
  return `| ${label} | ${ms(percentile(times, 50))} | ${ms(percentile(times, 95))} | ${ms(Math.max(...times))} |`;
}

try {
  await cleanup();
  const me = await customer();
  const [mySeat] = await freeSeats(1);
  const hold = await (await post("/api/reservations", { performanceId: PERF, performanceSeatIds: [mySeat], idempotencyKey: randomUUID() }, me)).json();
  await post("/api/payments", { reservationId: hold.data.id, outcome: "SUCCESS", idempotencyKey: randomUUID() }, me);
  const get = (path, cookie) => () => fetch(`${baseUrl}${path}`, { headers: cookie ? { Cookie: cookie } : {} });

  console.log(`\n### Response times (${SAMPLES} sequential requests each, after one warm-up)\n`);
  console.log("| Request | p50 | p95 | max |\n|---|---|---|---|");
  for (const row of [
    await latency("What's on page", get("/productions")),
    await latency("Production details page", get(`/productions/${PRODUCTION}`)),
    await latency("Seat map page", get(`/performances/${PERF}`)),
    await latency("Live seat status API (polled every 5 s)", get(`/api/performances/${PERF}/seats`)),
    await latency("My bookings page (signed in)", get("/account", me)),
    await latency("Booking details page", get(`/account/bookings/${hold.data.id}`, me)),
    await latency("PDF ticket generation", get(`/api/reservations/${hold.data.id}/ticket`, me)),
  ]) console.log(row);

  // Booking API: hold one seat then pay, one customer at a time.
  const holdTimes = [];
  const payTimes = [];
  for (let i = 0; i < 10; i += 1) {
    const cookie = await customer();
    const [seat] = await freeSeats(1);
    const h = await timed(() => post("/api/reservations", { performanceId: PERF, performanceSeatIds: [seat], idempotencyKey: randomUUID() }, cookie));
    const body = await h.result.json();
    holdTimes.push(h.ms);
    const p = await timed(() => post("/api/payments", { reservationId: body.data.id, outcome: "SUCCESS", idempotencyKey: randomUUID() }, cookie));
    await p.result.arrayBuffer();
    payTimes.push(p.ms);
  }
  console.log(`\n### Booking API (10 customers, one after another)\n`);
  console.log("| Request | p50 | p95 |\n|---|---|---|");
  console.log(`| Hold seats (POST /api/reservations) | ${ms(percentile(holdTimes, 50))} | ${ms(percentile(holdTimes, 95))} |`);
  console.log(`| Pay (POST /api/payments) | ${ms(percentile(payTimes, 50))} | ${ms(percentile(payTimes, 95))} |`);

  // Throughput: 25 customers each hold a different seat at the same moment.
  const crowd = await Promise.all(Array.from({ length: 25 }, () => customer()));
  const seats = await freeSeats(25);
  const burst = await timed(() => Promise.all(crowd.map((cookie, i) => post("/api/reservations", { performanceId: PERF, performanceSeatIds: [seats[i]], idempotencyKey: randomUUID() }, cookie))));
  const burstOk = burst.result.filter((r) => r.status === 201).length;

  // Contention: 20 customers race for the same seat.
  const racers = await Promise.all(Array.from({ length: 20 }, () => customer()));
  const [contested] = await freeSeats(1);
  const race = await timed(() => Promise.all(racers.map((cookie) => post("/api/reservations", { performanceId: PERF, performanceSeatIds: [contested], idempotencyKey: randomUUID() }, cookie))));
  const raceStatuses = race.result.map((r) => r.status);
  const [{ n: activeRows }] = await query("SELECT count(*)::int AS n FROM reservation_seats WHERE performance_seat_id = $1 AND status = 'ACTIVE'", [contested]);

  console.log(`\n### Concurrency\n`);
  console.log("| Scenario | Result | Wall time | Throughput |\n|---|---|---|---|");
  console.log(`| 25 customers hold 25 different seats at once | ${burstOk}/25 succeeded | ${ms(burst.ms)} | ${(25 / (burst.ms / 1000)).toFixed(0)} bookings/s |`);
  console.log(`| 20 customers race for 1 seat | ${raceStatuses.filter((s) => s === 201).length} succeeded, ${raceStatuses.filter((s) => s === 409).length} told "just taken", ${activeRows} active booking row(s) | ${ms(race.ms)} | – |`);
} finally {
  await cleanup();
  await pool.end();
}
