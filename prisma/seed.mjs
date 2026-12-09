import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const venueId = "00000000-0000-4000-8000-000000000001";
const auditoriumId = "00000000-0000-4000-8000-000000000002";

// Shows are 1, 3, 5 and 7 days from today at 19:30 UTC, so the seed data never goes stale.
const today = new Date();
const seatTypeByRow = { A: "STANDARD", B: "STANDARD", C: "PREMIUM", D: "PREMIUM", E: "VIP", F: "VIP" };
const priceByCategory = { STANDARD: "10.00", PREMIUM: "15.00", VIP: "20.00" };

const productions = [
  ["00000000-0000-4000-8000-000000000101", "The Last Matinee", "FILM", "A projectionist discovers an unfinished film with a startling connection to her family.", 112],
  ["00000000-0000-4000-8000-000000000102", "Northern Lights", "FILM", "A quiet road trip becomes a vivid story of friendship and second chances.", 98],
  ["00000000-0000-4000-8000-000000000103", "Paper Kingdom", "THEATRE", "A playful stage adventure about a young cartographer rebuilding a lost world.", 105],
  ["00000000-0000-4000-8000-000000000104", "The Glass Garden", "THEATRE", "A chamber drama set inside a once-glorious conservatory.", 120],
];

async function seed() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE TABLE reservation_seats, reservations, performance_seats, performances, seats, auditoriums, venues, productions, customers CASCADE");

    await client.query(
      "INSERT INTO venues (id, name, address_label) VALUES ($1, $2, $3)",
      [venueId, "The Regent", "18 Market Square"],
    );
    await client.query(
      "INSERT INTO auditoriums (id, venue_id, name, capacity) VALUES ($1, $2, $3, $4)",
      [auditoriumId, venueId, "Grand Hall", 48],
    );

    for (const production of productions) {
      await client.query(
        "INSERT INTO productions (id, title, production_type, synopsis, runtime_minutes) VALUES ($1, $2, $3::\"ProductionType\", $4, $5)",
        production,
      );
    }

    const seats = [];
    for (const rowLabel of ["A", "B", "C", "D", "E", "F"]) {
      for (let seatNumber = 1; seatNumber <= 8; seatNumber += 1) {
        const id = `00000000-0000-4000-8000-${String(seats.length + 301).padStart(12, "0")}`;
        // Categories run by row: A–B (nearest the screen) Standard, C–D Premium, E–F VIP.
        const seatType = seatTypeByRow[rowLabel];
        seats.push([id, auditoriumId, rowLabel, seatNumber, seatType]);
        await client.query(
          "INSERT INTO seats (id, auditorium_id, row_label, seat_number, seat_type) VALUES ($1, $2, $3, $4, $5)",
          seats.at(-1),
        );
      }
    }

    for (const [index, production] of productions.entries()) {
      const performanceId = `00000000-0000-4000-8000-${String(index + 201).padStart(12, "0")}`;
      const startsAt = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1 + index * 2, 19, 30));
      const endsAt = new Date(startsAt.getTime() + production[4] * 60_000);
      await client.query(
        "INSERT INTO performances (id, production_id, auditorium_id, starts_at, ends_at) VALUES ($1, $2, $3, $4, $5)",
        [performanceId, production[0], auditoriumId, startsAt, endsAt],
      );

      for (const [seatId, , , , seatType] of seats) {
        const performanceSeatId = `00000000-0000-4000-8000-${String(index * seats.length + seats.findIndex(([id]) => id === seatId) + 401).padStart(12, "0")}`;
        const unitPrice = priceByCategory[seatType];
        if (!unitPrice) throw new Error(`Unknown seat category: ${seatType}`);
        await client.query(
          "INSERT INTO performance_seats (id, performance_id, seat_id, unit_price, updated_at) VALUES ($1, $2, $3, $4, NOW())",
          [performanceSeatId, performanceId, seatId, unitPrice],
        );
      }
    }

    await client.query("COMMIT");
    console.log(`Seeded ${productions.length} productions, 4 performances, and ${seats.length} seats per performance.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
