import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { bookViaApi, createAccount, freeSeats, PERFORMANCES, seatButton, sql } from "./helpers";

test.describe("Booking journey", () => {
  test("hold seats, decline, retry, then a confirmed ticket and a valid PDF", async ({ page, context }) => {
    await createAccount(context.request, { name: "Journey Customer" });
    const [premium] = await freeSeats(PERFORMANCES.glassGarden, 1, ["C", "D"]);
    const [vip] = await freeSeats(PERFORMANCES.glassGarden, 1, ["E", "F"]);

    await page.goto(`/performances/${PERFORMANCES.glassGarden}`);
    await seatButton(page, premium.label).click();
    await seatButton(page, vip.label).click();
    await page.getByRole("button", { name: "Continue to payment" }).first().click();

    // 10-minute hold
    await expect(page).toHaveURL(/\/reservations\/payment\//);
    await expect(page.getByText("Seats held for")).toBeVisible();
    await expect(page.locator("strong.num").filter({ hasText: /^(10:00|09:\d\d)$/ })).toBeVisible();
    const reservationId = page.url().split("/").pop()!;
    expect((await sql<{ status: string }>("SELECT status::text FROM reservations WHERE id = $1", [reservationId]))[0].status).toBe("PENDING_PAYMENT");
    for (const seat of [premium, vip]) {
      expect((await sql<{ status: string }>("SELECT status::text FROM performance_seats WHERE id = $1", [seat.id]))[0].status).toBe("HELD");
    }

    // Declined, then retried
    await page.getByRole("button", { name: "Simulate a declined payment" }).click();
    await expect(page.locator(".alert").filter({ hasText: "declined" })).toBeVisible();
    await page.getByRole("button", { name: "Pay £35.00" }).click();

    // Confirmed ticket
    await expect(page.getByRole("heading", { name: "Booking confirmed" })).toBeVisible();
    const ticket = page.getByRole("article", { name: "Digital ticket" });
    await expect(ticket).toContainText([premium.label, vip.label].sort((a, b) => a.localeCompare(b, "en", { numeric: true })).join(", "));
    await expect(ticket.getByRole("img", { name: /Entry QR code/ })).toBeVisible();

    // PDF download
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download PDF ticket" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^ticket-KB-[0-9A-F]{8}\.pdf$/);
    const pdf = await readFile((await download.path())!);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2000);
  });

  test("booking history, then cancelling a paid booking refunds it and frees the seat", async ({ page, context }) => {
    await createAccount(context.request);
    const [seat] = await freeSeats(PERFORMANCES.glassGarden, 1);
    const booking = await bookViaApi(context, PERFORMANCES.glassGarden, [seat.id]);

    await page.goto("/account");
    await expect(page.getByRole("link", { name: /^Upcoming 1$/ })).toBeVisible();
    await page.getByRole("link", { name: "View booking" }).click();
    await expect(page.locator(".crumbs")).toContainText(booking.bookingReference);

    await page.getByRole("button", { name: "Cancel booking and get a refund" }).click();
    await page.getByRole("button", { name: `Cancel and refund £${booking.total}` }).click();
    await expect(page.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText(/reference RF-[0-9A-F]{8}/);
    await expect(page.getByRole("table")).toContainText("Refunded");

    await page.goto("/account?status=cancelled");
    await expect(page.getByRole("main")).toContainText(booking.bookingReference);
    await page.goto(`/performances/${PERFORMANCES.glassGarden}`);
    await expect(seatButton(page, seat.label)).toBeEnabled();
  });

  test("an unpaid hold expires and its seats go back on sale", async ({ page, context }) => {
    await createAccount(context.request);
    const [seat] = await freeSeats(PERFORMANCES.glassGarden, 1);
    const hold = await bookViaApi(context, PERFORMANCES.glassGarden, [seat.id], { pay: false });

    await sql("UPDATE reservations SET expires_at = now() - interval '1 second' WHERE id = $1", [hold.id]);
    await page.goto(`/reservations/payment/${hold.id}`);
    await expect(page.getByText("Your 10-minute seat hold has ended")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Pay / })).toHaveCount(0);

    await page.goto(`/performances/${PERFORMANCES.glassGarden}`);
    await expect(seatButton(page, seat.label)).toBeEnabled();
    await page.goto("/account?status=expired");
    await expect(page.getByRole("main")).toContainText(hold.bookingReference);
  });

  test("an account with an unconfirmed email is asked to confirm it before booking", async ({ page, context }) => {
    await createAccount(context.request, { verified: false });
    const [seat] = await freeSeats(PERFORMANCES.glassGarden, 1);
    await page.goto(`/performances/${PERFORMANCES.glassGarden}`);
    await seatButton(page, seat.label).click();
    await page.getByRole("link", { name: "Confirm your email to continue" }).first().click();
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  });

  test("other customers' bookings, tickets and PDFs are not reachable by changing the URL", async ({ browser }) => {
    const owner = await browser.newContext();
    const stranger = await browser.newContext();
    try {
      await createAccount(owner.request);
      await createAccount(stranger.request);
      const [seat] = await freeSeats(PERFORMANCES.glassGarden, 1);
      const booking = await bookViaApi(owner, PERFORMANCES.glassGarden, [seat.id]);
      const page = await stranger.newPage();
      for (const path of [`/account/bookings/${booking.id}`, `/reservations/confirmation/${booking.id}`, `/reservations/payment/${booking.id}`]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { name: "We couldn't find that page" }), path).toBeVisible();
        await expect(page.getByRole("main")).not.toContainText(booking.bookingReference);
      }
      expect((await stranger.request.get(`/api/reservations/${booking.id}/ticket`)).status()).toBe(404);
      expect((await stranger.request.post(`/api/reservations/${booking.id}/cancel`)).status()).toBe(404);
    } finally {
      await owner.close();
      await stranger.close();
    }
  });
});
