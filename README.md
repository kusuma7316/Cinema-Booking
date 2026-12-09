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
docker compose down  # Stop the local PostgreSQL container
```

The database is local to Docker and contains fictional data only. The supplied seed script resets the project tables before inserting the baseline catalogue and seat inventory.

For the detailed transfer checklist and the exact list of files to share, see [HANDOVER.md](HANDOVER.md).
