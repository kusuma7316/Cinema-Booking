import { expect, test } from "@playwright/test";

import { createAccount, emailLink, field, freeSeats, PASSWORD, PERFORMANCES, seatButton, uniqueEmail } from "./helpers";

test.describe("Accounts", () => {
  test("sign up mid-booking, confirm by email, and come back to the same seats", async ({ page }) => {
    const email = uniqueEmail("signup");
    const [seat] = await freeSeats(PERFORMANCES.paperKingdom, 1);

    await page.goto(`/performances/${PERFORMANCES.paperKingdom}`);
    await seatButton(page, seat.label).click();
    await page.getByRole("link", { name: "Sign in to continue" }).first().click();
    await page.getByRole("link", { name: "Create an account" }).click();
    await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
    await field(page, "Full name").fill("New Customer");
    await field(page, "Email").fill(email);
    await field(page, "Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText(email);

    await page.goto(await emailLink(email, "Confirm your email address"));
    await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
    await page.getByRole("link", { name: "Continue" }).click();
    await expect(seatButton(page, seat.label)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Continue to payment" }).first()).toBeVisible();
  });

  test("registration rejects bad input and duplicate emails", async ({ page, request }) => {
    const { email } = await createAccount(request);
    await page.goto("/register");
    const password = field(page, "Password");
    await password.fill("short");
    expect(await password.evaluate((input: HTMLInputElement) => input.validity.tooShort)).toBe(true);
    const emailField = field(page, "Email");
    await emailField.fill("not-an-email");
    expect(await emailField.evaluate((input: HTMLInputElement) => input.validity.typeMismatch)).toBe(true);

    await field(page, "Full name").fill("Someone Else");
    await emailField.fill(email);
    await password.fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.locator(".alert").filter({ hasText: "An account with this email already exists" })).toBeVisible();
  });

  test("sign in, sign out, and the header follows", async ({ page, request }) => {
    const { email } = await createAccount(request);
    await page.goto("/login");
    await field(page, "Email").fill(email);
    await field(page, "Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "My bookings" })).toBeVisible();

    await nav.getByRole("button", { name: "Sign out" }).click();
    await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
    await page.goto("/account");
    await expect(page).toHaveURL(/\/login\?next=(%2F|\/)account$/);
  });

  test("wrong passwords are refused, then sign-in locks after five attempts", async ({ page, request }) => {
    const { email } = await createAccount(request);
    await page.goto("/login");
    await field(page, "Email").fill(email);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await field(page, "Password").fill(`wrong-password-${attempt}`);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.locator(".alert")).toHaveText("Email or password is incorrect.");
    }
    await field(page, "Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator(".alert").filter({ hasText: "Too many sign-in attempts" })).toBeVisible();
  });

  test("forgot password: email link, new password, signed in", async ({ page, request }) => {
    const { email } = await createAccount(request);
    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    // Wait for the new page: until then the (soon hidden) sign-in form's Email field is still the visible one.
    await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
    await field(page, "Email").fill(email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("If an account exists for that email")).toBeVisible();

    await page.goto(await emailLink(email, "Reset your password"));
    await field(page, "New password").fill("a-brand-new-password");
    await field(page, "Confirm new password").fill("a-different-password");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("The passwords don't match.")).toBeVisible();

    await field(page, "Confirm new password").fill("a-brand-new-password");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("Your password has been changed")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My bookings" })).toBeVisible();

    // The old password no longer works; the new one does.
    expect((await request.post("/api/auth/login", { data: { email, password: PASSWORD } })).status()).toBe(401);
    expect((await request.post("/api/auth/login", { data: { email, password: "a-brand-new-password" } })).status()).toBe(200);
  });
});
