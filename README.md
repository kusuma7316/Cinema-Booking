# Cinema Booking

Cinema Booking is a Next.js and PostgreSQL prototype for browsing fictional cinema and theatre productions, viewing performance information, selecting seats, and reviewing a reservation before confirmation.

## Requirements

- Node.js 22 LTS or later
- Docker Desktop with the Docker engine running

## Start the project

In PowerShell, from the project folder:

```powershell
Copy-Item .env.example .env
npm ci
docker compose up -d
npm run db:deploy
npm run db:generate
npm run db:seed
npm run dev
```

Open `http://127.0.0.1:3000` in a browser.

## Useful commands

```powershell
npm run dev          # Start the development server
npm run build        # Create a production build
npm run lint         # Run code-quality checks
npm run db:seed      # Restore deterministic fictional data
npm test             # Lint + every browser and API test (builds and starts its own server)
npm run test:e2e     # Browser tests only (Playwright)
npm run test:e2e:report  # Open the last HTML test report (with screenshots at 5 screen sizes)
npm run test:reservations  # API checks only, against a server you started (default http://127.0.0.1:3000)
npm run benchmark -- http://127.0.0.1:3123  # Response times, concurrency and PDF timings (production build)
docker compose down  # Stop the local PostgreSQL container
```

## How booking works

1. Anyone can browse What's on and the seat maps. Categories run by row: A–B Standard £10, C–D Premium £15, E–F VIP £20 (row A is nearest the screen).
2. Booking needs an account with a confirmed email (`/register`, `/login`). Registering emails a confirmation link (valid 24 hours, single use) that brings you back to your seat selection. **Forgot password?** on the sign-in page emails a reset link (valid 1 hour, single use); resetting signs out every other device. Passwords are salted scrypt hashes; session and email-link tokens are stored only as SHA-256 hashes; resend and reset emails are limited to one a minute per account, and the reset form answers the same whether or not an account exists.
3. **Continue to payment** on the seat map immediately locks the chosen seats in PostgreSQL (`SELECT … FOR UPDATE`) and creates a `PENDING_PAYMENT` reservation held for 10 minutes. Two customers can never hold the same seat: the second gets "just taken".
4. The seat map refreshes availability every 5 seconds (and when you return to the tab), so seats other customers take disappear and are removed from your selection with a message.
5. The payment page shows a countdown, mock Pay / Decline buttons and **Cancel and release these seats**. Paying confirms the booking (seats `BOOKED`); the confirmation page has a printable ticket whose QR holds a random ticket code, never customer details.
6. Bookings, payment and tickets belong to the account that made them: anyone else gets "not found". **My bookings** (`/account`) is the full history, filterable by Upcoming, Awaiting payment, Past, Cancelled and Expired, and searchable by booking reference. Each booking has a details page with every payment attempt and any refund.
7. Confirmed bookings have a **Download PDF ticket** button (owner only; the QR holds a random ticket code, never personal data).
8. Paid bookings can be cancelled online up to **2 hours before the performance**. Cancellation is one database transaction: the reservation becomes `CANCELLED`, the payment `REFUNDED` with an `RF-` reference (simulated refund), the seats go back on sale and the ticket stops working. Repeating the request never refunds twice.
9. Unpaid holds expire automatically and their seats go back on sale.

`npm run test:reservations` checks all of this against the running app, including concurrent bookings by several accounts.

## Admin: movies, theaters, shows and prices

Admins manage everything customers can book at `/admin` (an **Admin** link appears in the header for them):

- **Theaters**: add a theater, then its screens. A screen is built from rows × seats per row; the back rows are VIP, the rows in front of them Premium, the rest Standard.
- **Movies**: title, film or theatre, running time, description, poster image, and whether it is on sale.
- **Shows**: pick a title and screen, the date and time (UK time), and the price of each seat category. Shows can't overlap on the same screen, and a show with bookings can't be deleted.

Who is an admin: list their emails, comma-separated, in `ADMIN_EMAILS` (`.env` locally, Environment Variables on Vercel). The account must exist and have a confirmed email address.

Posters are stored in Vercel Blob in production: in Vercel open **Storage → Create → Blob**, connect it to the project, and redeploy (this adds `BLOB_READ_WRITE_TOKEN`). Locally, without that token, posters are saved to `public/uploads`.

## Testing

`npm test` runs lint, then Playwright, which builds the app, starts it on port 3123 and runs:

- **Browser journeys** (`tests/e2e/`): browsing and search, seat selection and totals, the 10-seat limit, two customers competing for one seat, hold → declined payment → retry → ticket → PDF download, booking history, cancellation with refund, expired holds, unconfirmed accounts, URL tampering with other customers' bookings, sign-up with email confirmation, sign-in, lockout and password reset. Emails are read from Mailpit, exactly as a customer would.
- **Responsive checks** at 320, 390, 768, 1024 and 1440px for What's on, the seat map, payment, ticket, My bookings and booking details. They check there's no sideways scrolling, the header stays on one row, the seat map fits and the main action is on screen. A screenshot of every page at every size is in the HTML report.
- **API regression** (`scripts/test-reservations.mjs`): 57 checks covering concurrent bookings (including five customers racing for one seat), idempotency, payments, refunds, cancellation cut-off, ownership, tokens, PDFs and sign-in limits.

Prerequisites: `docker compose up -d` (PostgreSQL and Mailpit) and seeded data (`npm run db:seed`). First time only: `npx playwright install chromium`. Tests only create `@example.test` customers and remove them afterwards.

### Email

Locally, `docker compose up -d` also starts **Mailpit**, which catches every email the app sends: open <http://localhost:8025> to read confirmation and reset emails. Nothing reaches real inboxes. For a real deployment set `SMTP_URL` to your mail provider (for example `smtps://user:pass@smtp.example.com:465`), `MAIL_FROM`, and `APP_URL` to the public site address used in email links.

#### Sending real email (Resend)

The app sends email over plain SMTP, so switching to [Resend](https://resend.com) is configuration only:

1. Create a Resend account and an API key (it starts `re_`). Keep it out of chat, Git and browser code: it belongs only in `.env`, which Git ignores.
2. In `.env`, replace the two email lines (see `.env.example`):
   ```
   SMTP_URL="smtps://resend:re_YOUR_API_KEY@smtp.resend.com:465"
   MAIL_FROM="Cinema Booking <onboarding@resend.dev>"
   ```
   `onboarding@resend.dev` is Resend's test sender: it **only delivers to the address you signed up to Resend with**. To email anyone, verify a domain you own under Resend → Domains and use e.g. `Cinema Booking <bookings@your-domain.com>`.
3. Restart `npm run dev` (environment variables are read at start-up).

If Resend refuses a message, the account is still created and the error is logged as `[verification-email]` or `[password-reset-email]` in the server terminal; the customer can use "Resend confirmation". Email links are built from `APP_URL`, so with `http://localhost:3000` they only open on the laptop running the app.

The automated tests (`npm test`) always use Mailpit regardless of `.env`, so they never email real addresses. Run `npm run benchmark` and `npm run test:reservations` only against a server using Mailpit: they register dozens of `@example.test` accounts.

## Security and performance

The full audit (headers, sessions, authorization, database guarantees, privacy, dependencies and measured performance) is in [docs/SECURITY-PERFORMANCE-AUDIT.md](docs/SECURITY-PERFORMANCE-AUDIT.md). Highlights:

- Security headers on every response (CSP, frame blocking, nosniff, referrer and permissions policies, HSTS in production).
- API writes from other websites are refused; a customer can hold at most 10 seats at once.
- The database itself guarantees one live booking per seat and at most one payment per booking.
- Server logs never contain query values such as emails, hashes or tokens.

### Sign-in protection

Five failed sign-ins for one email (or 50 from one network address) within 15 minutes lock sign-in for 15 minutes. The lock is checked before the password, so even the right password is refused during it, and the reply is identical whether or not the account exists. A successful sign-in or a password reset clears the count. Behind a reverse proxy, make sure it sets `X-Forwarded-For`, which is used for the per-address limit.

The database is local to Docker and contains fictional data only. The supplied seed script resets the project tables before inserting the baseline catalogue and seat inventory.

For the detailed transfer checklist and the exact list of files to share, see [HANDOVER.md](HANDOVER.md).
