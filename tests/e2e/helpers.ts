import { expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";

export const PASSWORD = "correct-horse-battery";
export const MAILPIT = process.env.MAILPIT_URL ?? "http://localhost:8025";
export const PERFORMANCES = {
  lastMatinee: "00000000-0000-4000-8000-000000000201",
  northernLights: "00000000-0000-4000-8000-000000000202",
  paperKingdom: "00000000-0000-4000-8000-000000000203",
  glassGarden: "00000000-0000-4000-8000-000000000204",
};

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, idleTimeoutMillis: 1000, allowExitOnIdle: true });
export const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as T[];
export const closeDb = () => pool.end();

/** Every e2e customer uses an @example.test address, so cleanup never touches real data. */
export const uniqueEmail = (label: string) => `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.test`;

/** Creates an account through the real API. With a browser context's request, the context is signed in too. */
export async function createAccount(request: APIRequestContext, { verified = true, name = "E2E Customer", email = uniqueEmail("user") } = {}) {
  const response = await request.post("/api/auth/register", { data: { displayName: name, email, password: PASSWORD } });
  expect(response.status(), await response.text()).toBe(201);
  if (verified) await sql("UPDATE customers SET email_verified_at = now() WHERE email = $1", [email]);
  return { email, name };
}

/** Free seats chosen from the back of the list, so they rarely meet the API suite's seats (it starts from the front). */
export async function freeSeats(performanceId: string, count: number, rows?: string[]) {
  const seats = await sql<{ id: string; label: string; seat_type: string; unit_price: string }>(
    `SELECT ps.id, s.row_label || s.seat_number AS label, s.seat_type, ps.unit_price::text
     FROM performance_seats ps JOIN seats s ON s.id = ps.seat_id
     WHERE ps.performance_id = $1 AND ps.status = 'AVAILABLE' AND ($2::text[] IS NULL OR s.row_label = ANY($2))
     ORDER BY ps.id DESC LIMIT $3`,
    [performanceId, rows ?? null, count],
  );
  expect(seats.length, "not enough free seats: run npm run db:seed on a dev database").toBe(count);
  return seats;
}

/**
 * A form field by its label, visible copies only. Next.js keeps recently visited pages in the document (hidden)
 * for instant back-navigation, so the sign-in page's "Email" may still exist while you're on another form.
 */
export const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

export const seatButton = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^Seat ${label},`) });

/** Holds (and optionally pays for) seats through the API as the context's signed-in customer. */
export async function bookViaApi(context: BrowserContext, performanceId: string, seatIds: string[], { pay = true } = {}) {
  const hold = await context.request.post("/api/reservations", { data: { performanceId, performanceSeatIds: seatIds, idempotencyKey: `e2e-${crypto.randomUUID()}` } });
  expect(hold.status(), await hold.text()).toBe(201);
  const reservation = (await hold.json()).data as { id: string; bookingReference: string; total: string };
  if (pay) {
    const payment = await context.request.post("/api/payments", { data: { reservationId: reservation.id, outcome: "SUCCESS", idempotencyKey: `e2e-${crypto.randomUUID()}` } });
    expect(payment.status(), await payment.text()).toBe(200);
  }
  return reservation;
}

/** Waits for an email in Mailpit and returns the path of its link (links point at APP_URL; we replay the path). */
export async function emailLink(to: string, subject: string) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const { messages = [] } = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}" subject:"${subject}"`)}`)).json();
    if (messages.length) {
      const message = await (await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json();
      const url = new URL(message.Text.match(/https?:\/\/\S+\?token=\S+/)[0]);
      return `${url.pathname}${url.search}`;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`No "${subject}" email arrived for ${to}`);
}

/** Removes everything the tests created: customers, their bookings (seats go back on sale), attempts and emails. */
export async function cleanup() {
  await sql(`UPDATE performance_seats SET status = 'AVAILABLE' WHERE status IN ('HELD', 'BOOKED') AND id IN (
    SELECT rs.performance_seat_id FROM reservation_seats rs JOIN reservations r ON r.id = rs.reservation_id
    JOIN customers c ON c.id = r.customer_id WHERE c.email LIKE '%@example.test')`);
  await sql("DELETE FROM reservations WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE '%@example.test')");
  await sql("DELETE FROM customers WHERE email LIKE '%@example.test'");
  await sql("DELETE FROM login_attempts WHERE email LIKE '%@example.test'");
  await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent("to:example.test")}`, { method: "DELETE" }).catch(() => {});
}

/** Layout checks shared by the responsive tests. */
export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
}
