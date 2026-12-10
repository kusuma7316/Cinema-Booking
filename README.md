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
npm run test:reservations  # Check the reservation API (needs npm run dev running)
docker compose down  # Stop the local PostgreSQL container
```

## How booking works

1. Anyone can browse What's on and the seat maps. Categories run by row: A–B Standard £10, C–D Premium £15, E–F VIP £20 (row A is nearest the screen).
2. Booking needs an account with a confirmed email (`/register`, `/login`). Registering emails a confirmation link (valid 24 hours, single use) that brings you back to your seat selection. **Forgot password?** on the sign-in page emails a reset link (valid 1 hour, single use); resetting signs out every other device. Passwords are salted scrypt hashes; session and email-link tokens are stored only as SHA-256 hashes; resend and reset emails are limited to one a minute per account, and the reset form answers the same whether or not an account exists.
3. **Continue to payment** on the seat map immediately locks the chosen seats in PostgreSQL (`SELECT … FOR UPDATE`) and creates a `PENDING_PAYMENT` reservation held for 10 minutes. Two customers can never hold the same seat: the second gets "just taken".
4. The seat map refreshes availability every 5 seconds (and when you return to the tab), so seats other customers take disappear and are removed from your selection with a message.
5. The payment page shows a countdown, mock Pay / Decline buttons and **Cancel and release these seats**. Paying confirms the booking (seats `BOOKED`); the confirmation page has a printable ticket whose QR holds a random ticket code, never customer details.
6. Bookings, payment and tickets belong to the account that made them: anyone else gets "not found". **My bookings** (`/account`) lists your tickets and unpaid holds.
7. Unpaid holds expire automatically and their seats go back on sale.

`npm run test:reservations` checks all of this against the running app, including concurrent bookings by several accounts.

### Email

Locally, `docker compose up -d` also starts **Mailpit**, which catches every email the app sends: open <http://localhost:8025> to read confirmation and reset emails. Nothing reaches real inboxes. For a real deployment set `SMTP_URL` to your mail provider (for example `smtps://user:pass@smtp.example.com:465`), `MAIL_FROM`, and `APP_URL` to the public site address used in email links.

Known limits (prototype): no rate limiting of sign-in attempts yet.

The database is local to Docker and contains fictional data only. The supplied seed script resets the project tables before inserting the baseline catalogue and seat inventory.

For the detailed transfer checklist and the exact list of files to share, see [HANDOVER.md](HANDOVER.md).
