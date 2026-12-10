# Project Handover

## Files to share

Share the following source and configuration files and folders:

```text
cinema-booking/
├── .env.example
├── .gitignore
├── docker-compose.yml
├── eslint.config.mjs
├── next.config.ts
├── package.json
├── package-lock.json
├── prisma7.config.ts
├── tsconfig.json
├── README.md
├── PRODUCT.md
├── HANDOVER.md
├── prisma/
│   ├── schema.prisma
│   ├── seed.mjs
│   └── migrations/
├── public/
├── scripts/
├── tests/
├── docs/
├── playwright.config.ts
└── src/
```

The `src` folder contains the application pages, styles, API route, and database client. The `prisma` folder contains the database schema, first migration, and deterministic fictional seed data.

## Do not share

Do not include these local, generated, or editor-specific items in the transfer:

```text
node_modules/
.next/
generated/
.env
.git/
.claude/
.windsurf/
AGENTS.md
next-dev.out.log
next-dev.err.log
```

The recipient creates their own `.env` file from `.env.example`. No existing Docker database files or log files are required.

## Clean setup on another computer

1. Install Node.js 22 LTS and Docker Desktop.
2. Start Docker Desktop and wait until its engine is running.
3. Copy the shared files into a folder named `cinema-booking`.
4. Open PowerShell in that folder and run:

```powershell
Copy-Item .env.example .env
npm ci
docker compose up -d
npm run db:deploy
npm run db:generate
npm run db:seed
npm run dev
```

5. Open `http://127.0.0.1:3000`. Emails (account confirmation, password reset) appear in Mailpit at `http://localhost:8025`. To send real emails through Resend instead, see "Sending real email" in the README.

The Docker command creates a new local PostgreSQL container named `cinema-booking-postgres` and a Docker volume named `cinema-booking_postgres_data`. It does not use or modify an existing database outside this project.

## Verification

Run these commands after setup:

```powershell
docker compose ps
npm run lint
npm run build
npx playwright install chromium   # first time only
npm test
```

The PostgreSQL container should report `healthy`, and lint/build should complete without errors.

## If port 5432 is already in use

Change the port mapping in `docker-compose.yml` from `"5432:5432"` to `"5433:5432"`. Then update `DATABASE_URL` in `.env` to use port `5433` before running the database commands.
