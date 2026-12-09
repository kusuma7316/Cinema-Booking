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

1. The customer picks seats (Standard £10, Premium £15, VIP £20) and enters their name and email.
2. `POST /api/reservations` validates the request, locks the chosen seats in PostgreSQL (`SELECT … FOR UPDATE`), re-reads prices from the database and creates a `PENDING_PAYMENT` reservation with a `KB-` booking reference and a pending payment.
3. The seats are `HELD` for 10 minutes. Unpaid holds are released automatically the next time anyone views or books that performance.
4. If two customers try for the same seat at once, exactly one succeeds; the other gets a "seat just taken" message. Repeating the same request (double-click, retry) returns the original reservation instead of creating another.

Mock payment and the final confirmation page are the next step.

The database is local to Docker and contains fictional data only. The supplied seed script resets the project tables before inserting the baseline catalogue and seat inventory.

For the detailed transfer checklist and the exact list of files to share, see [HANDOVER.md](HANDOVER.md).
