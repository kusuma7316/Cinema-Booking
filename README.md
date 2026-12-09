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

1. The customer picks seats for an upcoming performance. Categories run by row: A–B Standard £10, C–D Premium £15, E–F VIP £20 (row A is nearest the screen). They enter their name and email. Performances that have already started can't be booked or paid for.
2. `POST /api/reservations` locks the chosen seats in PostgreSQL (`SELECT … FOR UPDATE`), re-reads prices from the database and creates a `PENDING_PAYMENT` reservation with a `KB-` booking reference. The seats are `HELD` for 10 minutes.
3. The payment page (`/reservations/payment/<id>`) shows a countdown and two mock buttons. `POST /api/payments` re-checks the hold and show time, then either confirms the booking (seats `BOOKED`, payment `SUCCEEDED`) or records a failed attempt so the customer can retry while the hold lasts. No card details are collected.
4. The confirmation page (`/reservations/confirmation/<id>`) is shown only for confirmed bookings and includes a digital ticket. Its QR code holds a random ticket code, never customer details.
5. Unpaid holds are released automatically the next time anyone views, books or pays for that performance.

Two customers can never hold or pay for the same seat, and repeating a request (double-click, retry) never creates a second reservation or payment. `npm run test:reservations` checks all of this against the running app.

Booking and payment pages are reached by their unguessable reservation ID (guest checkout, no login), and times are shown in UK time (`Europe/London`).

The database is local to Docker and contains fictional data only. The supplied seed script resets the project tables before inserting the baseline catalogue and seat inventory.

For the detailed transfer checklist and the exact list of files to share, see [HANDOVER.md](HANDOVER.md).
