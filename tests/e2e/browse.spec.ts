import { expect, test } from "@playwright/test";

import { createAccount, field, freeSeats, PERFORMANCES, seatButton } from "./helpers";

test.describe("Browsing", () => {
  test("the home page opens What's on with every production", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/productions$/);
    await expect(page.getByRole("heading", { level: 1, name: "What's on" })).toBeVisible();
    for (const title of ["Northern Lights", "Paper Kingdom", "The Glass Garden", "The Last Matinee"]) {
      await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
    }
  });

  test("search by title and filter by type", async ({ page }) => {
    await page.goto("/productions");
    const titles = page.locator("main li h2");

    await page.getByRole("searchbox", { name: "Search by title" }).fill("glass");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/q=glass/);
    await expect(titles).toHaveText(["The Glass Garden"]);

    await page.getByRole("link", { name: "Clear" }).click();
    await field(page, "Type").selectOption("FILM");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(titles).toHaveText(["Northern Lights", "The Last Matinee"]);

    await page.goto("/productions?q=no-such-show");
    await expect(page.getByText("Nothing matches your search.")).toBeVisible();
  });

  test("a production lists its performances, and the seat map shows the same showtime", async ({ page }) => {
    await page.goto("/productions");
    await page.getByRole("link", { name: "Paper Kingdom", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Paper Kingdom" })).toBeVisible();

    const performance = page.getByRole("region", { name: "Performances" }).getByRole("listitem").first();
    const date = (await performance.locator("time strong").innerText()).trim();
    const time = (await performance.locator("time span").innerText()).trim();
    await expect(performance).toContainText(/seats available|seats left/);

    await performance.getByRole("link", { name: "Choose seats" }).click();
    await expect(page).toHaveURL(new RegExp(`/performances/${PERFORMANCES.paperKingdom}`));
    await expect(page.getByRole("main").locator("header")).toContainText(`${date} · ${time}`);
  });
});

test.describe("Seat selection", () => {
  test("categories run by row and the total updates as seats are picked and removed", async ({ page }) => {
    await page.goto(`/performances/${PERFORMANCES.glassGarden}`);
    for (const [name, price, rows] of [["Standard", "£10.00", "Rows A–B"], ["Premium", "£15.00", "Rows C–D"], ["VIP", "£20.00", "Rows E–F"]]) {
      await expect(page.getByText(`${name}${price}${rows}`)).toBeVisible();
    }

    const [standard] = await freeSeats(PERFORMANCES.glassGarden, 1, ["A", "B"]);
    const [premium] = await freeSeats(PERFORMANCES.glassGarden, 1, ["C", "D"]);
    const [vip] = await freeSeats(PERFORMANCES.glassGarden, 1, ["E", "F"]);
    const summary = page.getByRole("complementary", { name: "Your seats" });

    for (const seat of [standard, premium, vip]) await seatButton(page, seat.label).click();
    await expect(summary).toContainText("3 seats");
    await expect(summary).toContainText("£45.00");
    await expect(seatButton(page, vip.label)).toHaveAttribute("aria-pressed", "true");

    await summary.getByRole("button", { name: `Remove seat ${vip.label}` }).click();
    await expect(summary).toContainText("2 seats");
    await expect(summary).toContainText("£25.00");
    await expect(summary.getByRole("link", { name: "Sign in to continue" })).toBeVisible();
  });

  test("no more than 10 seats per booking", async ({ page }) => {
    await page.goto(`/performances/${PERFORMANCES.glassGarden}`);
    const seats = await freeSeats(PERFORMANCES.glassGarden, 11);
    for (const seat of seats) await seatButton(page, seat.label).click();
    await expect(page.getByRole("complementary", { name: "Your seats" })).toContainText("10 seats");
    await expect(page.getByText("You can book up to 10 seats at a time.")).toBeVisible();
    await expect(seatButton(page, seats[10].label)).toHaveAttribute("aria-pressed", "false");
  });

  test("two customers: a seat one of them holds disappears for the other without reloading", async ({ browser }) => {
    const alice = await browser.newContext();
    const bob = await browser.newContext();
    try {
      await createAccount(alice.request, { name: "Alice" });
      await createAccount(bob.request, { name: "Bob" });
      const [seat] = await freeSeats(PERFORMANCES.northernLights, 1);
      const [a, b] = [await alice.newPage(), await bob.newPage()];
      for (const page of [a, b]) {
        await page.goto(`/performances/${PERFORMANCES.northernLights}`);
        await seatButton(page, seat.label).click();
      }

      await a.getByRole("button", { name: "Continue to payment" }).first().click();
      await expect(a).toHaveURL(/\/reservations\/payment\//);

      await expect(b.getByText(`${seat.label} was just taken by another customer`)).toBeVisible({ timeout: 10_000 });
      await expect(seatButton(b, seat.label)).toBeDisabled();
    } finally {
      await alice.close();
      await bob.close();
    }
  });
});
