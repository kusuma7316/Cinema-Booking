// Adds demo theaters, titles and two weeks of shows WITHOUT deleting anything (safe for the live database).
// Re-running only fills in what's missing. Usage: DATABASE_URL=... node scripts/seed-demo.mjs
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const screens = [
  { name: "Screen 1", rows: 8, perRow: 12, premiumRows: 2, vipRows: 2 },
  { name: "Screen 2", rows: 6, perRow: 10, premiumRows: 2, vipRows: 1 },
];
const titles = [
  ["The Last Matinee", "FILM", 112, "A projectionist discovers an unfinished film with a startling connection to her family."],
  ["Northern Lights", "FILM", 98, "A quiet road trip becomes a vivid story of friendship and second chances."],
  ["Harbour of Echoes", "FILM", 121, "A sound engineer returns to her coastal hometown and records the voices of a vanishing fishing village."],
  ["Midnight Signal", "FILM", 104, "A late-night radio host takes a call that seems to come from twenty years in the future."],
  ["The Clockmaker's Daughter", "FILM", 117, "In a city where time is rationed, a young apprentice learns to repair more than watches."],
  ["Paper Kingdom", "THEATRE", 105, "A playful stage adventure about a young cartographer rebuilding a lost world."],
  ["The Glass Garden", "THEATRE", 120, "A chamber drama set inside a once-glorious conservatory."],
  ["A Winter's Supper", "THEATRE", 95, "Six strangers snowed into a country inn discover they share a secret."],
];
const prices = { FILM: { STANDARD: "10.00", PREMIUM: "15.00", VIP: "20.00" }, THEATRE: { STANDARD: "20.00", PREMIUM: "30.00", VIP: "40.00" } };
const DAYS = 14;
const SLOTS_UTC = [[13, 0], [16, 30], [19, 30]]; // 3 shows per screen per day; longest title is 121 min, so no overlaps

async function seed() {
  const db = await pool.connect();
  const added = { screens: 0, titles: 0, shows: 0 };
  try {
    await db.query("BEGIN");

    let venue = (await db.query("SELECT id FROM venues WHERE name = 'The Regent'")).rows[0];
    venue ??= (await db.query("INSERT INTO venues (id, name, address_label) VALUES (gen_random_uuid(), 'The Regent', '18 Market Square') RETURNING id")).rows[0];

    const screenRows = [];
    for (const s of screens) {
      let screen = (await db.query("SELECT id FROM auditoriums WHERE venue_id = $1 AND name = $2", [venue.id, s.name])).rows[0];
      if (!screen) {
        screen = (await db.query("INSERT INTO auditoriums (id, venue_id, name, capacity) VALUES (gen_random_uuid(), $1, $2, $3) RETURNING id", [venue.id, s.name, s.rows * s.perRow])).rows[0];
        for (let row = 0; row < s.rows; row++) {
          const type = row >= s.rows - s.vipRows ? "VIP" : row >= s.rows - s.vipRows - s.premiumRows ? "PREMIUM" : "STANDARD";
          for (let n = 1; n <= s.perRow; n++) {
            await db.query("INSERT INTO seats (id, auditorium_id, row_label, seat_number, seat_type) VALUES (gen_random_uuid(), $1, $2, $3, $4)", [screen.id, String.fromCharCode(65 + row), n, type]);
          }
        }
        added.screens++;
      }
      screenRows.push((await db.query("SELECT id, seat_type FROM seats WHERE auditorium_id = $1", [screen.id])).rows.map((seat) => ({ ...seat, auditoriumId: screen.id })));
    }

    const productions = [];
    for (const [title, type, runtime, synopsis] of titles) {
      let production = (await db.query("SELECT id FROM productions WHERE title = $1", [title])).rows[0];
      if (!production) {
        production = (await db.query(`INSERT INTO productions (id, title, production_type, synopsis, runtime_minutes) VALUES (gen_random_uuid(), $1, $2::"ProductionType", $3, $4) RETURNING id`, [title, type, synopsis, runtime])).rows[0];
        added.titles++;
      }
      productions.push({ id: production.id, type, runtime });
    }

    const today = new Date();
    let turn = 0;
    for (let day = 1; day <= DAYS; day++) {
      for (const [hour, minute] of SLOTS_UTC) {
        const startsAt = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + day, hour, minute));
        for (const seats of screenRows) {
          const production = productions[turn++ % productions.length];
          const auditoriumId = seats[0].auditoriumId;
          // Skip a slot the screen already uses (from an earlier run or an admin-added show).
          const taken = await db.query("SELECT 1 FROM performances WHERE auditorium_id = $1 AND status = 'SCHEDULED' AND starts_at < $3 AND ends_at > $2", [auditoriumId, startsAt, new Date(startsAt.getTime() + production.runtime * 60_000)]);
          if (taken.rowCount) continue;
          const { id } = (await db.query("INSERT INTO performances (id, production_id, auditorium_id, starts_at, ends_at) VALUES (gen_random_uuid(), $1, $2, $3, $4) RETURNING id", [production.id, auditoriumId, startsAt, new Date(startsAt.getTime() + production.runtime * 60_000)])).rows[0];
          const price = prices[production.type];
          await db.query(
            "INSERT INTO performance_seats (id, performance_id, seat_id, unit_price, updated_at) SELECT gen_random_uuid(), $1, s.id, p.price, now() FROM unnest($2::uuid[], $3::numeric[]) AS p(seat_id, price) JOIN seats s ON s.id = p.seat_id",
            [id, seats.map((seat) => seat.id), seats.map((seat) => price[seat.seat_type])],
          );
          added.shows++;
        }
      }
    }

    await db.query("COMMIT");
    console.log(`Added ${added.screens} screens, ${added.titles} titles, ${added.shows} shows (nothing deleted).`);
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

seed().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
