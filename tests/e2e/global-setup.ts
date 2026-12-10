import { cleanup, MAILPIT, sql } from "./helpers";

export default async function globalSetup() {
  await sql("SELECT 1").catch((error) => {
    throw new Error(`PostgreSQL isn't reachable. Run "docker compose up -d" first. (${error.message})`);
  });
  const seats = await sql<{ n: number }>("SELECT count(*)::int AS n FROM performance_seats");
  if (!seats[0].n) throw new Error('No seed data. Run "npm run db:seed" on a development database first.');
  await fetch(`${MAILPIT}/api/v1/info`).catch(() => {
    throw new Error(`Mailpit isn't reachable at ${MAILPIT}. Run "docker compose up -d" first.`);
  });
  await cleanup(); // the pool stays open: teardown runs in this same process and closes it
}
