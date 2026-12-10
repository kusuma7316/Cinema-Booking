import { expect, test, type Page } from "@playwright/test";

import { bookViaApi, createAccount, expectNoHorizontalScroll, freeSeats, PERFORMANCES, seatButton } from "./helpers";

const WIDTHS = [
  { name: "small phone", width: 320, height: 640 },
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "laptop", width: 1024, height: 768 },
  { name: "desktop", width: 1440, height: 900 },
];

async function checkLayout(page: Page, label: string) {
  await expect(page.getByRole("heading", { level: 1 }), label).toBeVisible();
  await expectNoHorizontalScroll(page);
  const header = await page.locator(".site-header").boundingBox();
  expect(header!.height, `${label}: header should stay on one row`).toBeLessThanOrEqual(72);
  await test.info().attach(`${label} (${page.viewportSize()!.width}px)`, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
}

for (const viewport of WIDTHS) {
  test(`key pages work at ${viewport.width}px (${viewport.name})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    try {
      await createAccount(context.request);
      const [paidSeat, heldSeat, pickSeat] = await freeSeats(PERFORMANCES.paperKingdom, 3);
      const confirmed = await bookViaApi(context, PERFORMANCES.paperKingdom, [paidSeat.id]);
      const pending = await bookViaApi(context, PERFORMANCES.paperKingdom, [heldSeat.id], { pay: false });
      const page = await context.newPage();

      await page.goto("/productions");
      await checkLayout(page, "What's on");

      await page.goto(`/performances/${PERFORMANCES.paperKingdom}`);
      await seatButton(page, pickSeat.label).click();
      const seatMapFits = await page.locator('[aria-label="Seat map"] > div').last().evaluate((el) => el.scrollWidth <= el.clientWidth);
      expect(seatMapFits, "all seats fit without scrolling the seat map").toBe(true);
      // Below 960px the total and Continue move into a bar fixed to the bottom of the screen.
      const continueButton = page.getByRole("button", { name: "Continue to payment" });
      await expect(viewport.width <= 960 ? continueButton.last() : continueButton.first()).toBeInViewport();
      await checkLayout(page, "Seat map");

      await page.goto(`/reservations/payment/${pending.id}`);
      await expect(page.getByRole("button", { name: /^Pay £/ })).toBeVisible();
      await checkLayout(page, "Payment");

      await page.goto(`/reservations/confirmation/${confirmed.id}`);
      await expect(page.getByRole("article", { name: "Digital ticket" })).toBeVisible();
      await checkLayout(page, "Ticket");

      await page.goto("/account");
      await expect(page.getByRole("link", { name: /^All 2$/ })).toBeVisible();
      await checkLayout(page, "My bookings");

      await page.goto(`/account/bookings/${confirmed.id}`);
      await expect(page.getByRole("button", { name: "Cancel booking and get a refund" })).toBeVisible();
      await checkLayout(page, "Booking details");
    } finally {
      await context.close();
    }
  });
}
