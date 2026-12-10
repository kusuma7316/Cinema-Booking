"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { AdminError, requireAdmin, savePoster } from "@/lib/admin";
import { db } from "@/lib/db";
import { formatDate, formatTime, londonToUtc } from "@/lib/format";

// Every action: check admin, run, then go back to the page with a message in the URL (?ok= or ?error=).
async function run(path: string, work: () => Promise<string>): Promise<never> {
  await requireAdmin();
  let message: string;
  try {
    message = await work();
  } catch (error) {
    if (error instanceof AdminError) redirect(`${path}?error=${encodeURIComponent(error.message)}`);
    if (error instanceof z.ZodError) redirect(`${path}?error=${encodeURIComponent(error.issues[0].message)}`);
    throw error;
  }
  revalidatePath("/", "layout");
  redirect(`${path}?ok=${encodeURIComponent(message)}`);
}

const fields = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === "string"));
const id = z.uuid("Choose an item from the list.");
const whole = (label: string, min: number, max: number) =>
  z.coerce.number({ error: `${label} must be a number.` }).int(`${label} must be a whole number.`).min(min, `${label} must be at least ${min}.`).max(max, `${label} can be at most ${max}.`);
const price = (label: string) =>
  z.coerce.number({ error: `Enter the ${label} price.` }).min(0, `The ${label} price can't be negative.`).max(1000, `The ${label} price can be at most £1,000.`).transform((value) => value.toFixed(2));

// ---- Theaters and screens ----

const venueSchema = z.object({
  name: z.string().trim().min(1, "Enter the theater name.").max(100),
  addressLabel: z.string().trim().min(1, "Enter the theater address.").max(200),
});

export async function createVenue(form: FormData) {
  return run("/admin/theaters", async () => {
    const venue = await db.venue.create({ data: venueSchema.parse(fields(form)) });
    return `Theater added: ${venue.name}. Now add its screens.`;
  });
}

export async function deleteVenue(form: FormData) {
  return run("/admin/theaters", async () => {
    const venueId = id.parse(form.get("id"));
    if (await db.auditorium.count({ where: { venueId } })) throw new AdminError("Delete this theater's screens first.");
    const venue = await db.venue.delete({ where: { id: venueId } });
    return `Theater deleted: ${venue.name}.`;
  });
}

const screenSchema = z
  .object({
    venueId: id,
    name: z.string().trim().min(1, "Enter the screen name.").max(60),
    rows: whole("Rows", 1, 26),
    seatsPerRow: whole("Seats per row", 1, 40),
    premiumRows: whole("Premium rows", 0, 26),
    vipRows: whole("VIP rows", 0, 26),
  })
  .refine((screen) => screen.premiumRows + screen.vipRows <= screen.rows, "Premium and VIP rows together can't be more than the number of rows.");

/** Rows are lettered from the front (A); the back rows are VIP, the ones in front of them Premium, the rest Standard. */
export async function createScreen(form: FormData) {
  return run("/admin/theaters", async () => {
    const screen = screenSchema.parse(fields(form));
    const seats = Array.from({ length: screen.rows }, (_, row) => {
      const seatType = row >= screen.rows - screen.vipRows ? "VIP" : row >= screen.rows - screen.vipRows - screen.premiumRows ? "PREMIUM" : "STANDARD";
      return Array.from({ length: screen.seatsPerRow }, (_, seat) => ({ rowLabel: String.fromCharCode(65 + row), seatNumber: seat + 1, seatType }));
    }).flat();
    try {
      await db.auditorium.create({
        data: { venueId: screen.venueId, name: screen.name, capacity: seats.length, seats: { createMany: { data: seats } } },
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") throw new AdminError(`This theater already has a screen called ${screen.name}.`);
      throw error;
    }
    return `Screen added: ${screen.name}, ${seats.length} seats.`;
  });
}

export async function deleteScreen(form: FormData) {
  return run("/admin/theaters", async () => {
    const auditoriumId = id.parse(form.get("id"));
    if (await db.performance.count({ where: { auditoriumId } })) throw new AdminError("This screen has shows. Delete its shows first.");
    const screen = await db.auditorium.delete({ where: { id: auditoriumId } }); // its seats go with it
    return `Screen deleted: ${screen.name}.`;
  });
}

// ---- Movies ----

const movieSchema = z.object({
  title: z.string().trim().min(1, "Enter the title.").max(150),
  productionType: z.enum(["FILM", "THEATRE"], "Choose film or theatre."),
  synopsis: z.string().trim().min(1, "Enter a short description.").max(2000),
  runtimeMinutes: whole("Running time", 1, 600),
});

export async function saveMovie(form: FormData) {
  const movieId = form.get("id") ? String(form.get("id")) : null;
  return run(movieId ? `/admin/movies/${movieId}` : "/admin/movies", async () => {
    const data = { ...movieSchema.parse(fields(form)), active: form.get("active") === "on" };
    const poster = form.get("poster");
    const posterUrl = poster instanceof File && poster.size > 0 ? await savePoster(poster) : undefined;
    if (movieId) {
      await db.production.update({ where: { id: id.parse(movieId) }, data: { ...data, ...(posterUrl && { posterUrl }) } });
      return `Saved: ${data.title}.`;
    }
    await db.production.create({ data: { ...data, posterUrl } });
    return `Added: ${data.title}. Now add its shows.`;
  });
}

export async function deleteMovie(form: FormData) {
  return run("/admin/movies", async () => {
    const productionId = id.parse(form.get("id"));
    if (await db.performance.count({ where: { productionId } })) throw new AdminError("This title has shows, so it can't be deleted. Untick “On sale” to hide it instead.");
    const movie = await db.production.delete({ where: { id: productionId } });
    return `Deleted: ${movie.title}.`;
  });
}

// ---- Shows ----

const showSchema = z.object({
  productionId: id,
  auditoriumId: id,
  startsAt: z.string().min(1, "Choose the date and time."),
  standardPrice: price("Standard"),
  premiumPrice: price("Premium"),
  vipPrice: price("VIP"),
});

export async function createShow(form: FormData) {
  return run("/admin/shows", async () => {
    const show = showSchema.parse(fields(form));
    const startsAt = londonToUtc(show.startsAt);
    if (!startsAt) throw new AdminError("Choose a valid date and time.");
    if (startsAt <= new Date()) throw new AdminError("The show must start in the future.");
    const prices: Record<string, string> = { STANDARD: show.standardPrice, PREMIUM: show.premiumPrice, VIP: show.vipPrice };

    return db.$transaction(async (tx) => {
      // Locks the screen so two admins adding shows at once can't double-book it.
      await tx.$queryRaw`SELECT id FROM auditoriums WHERE id = ${show.auditoriumId}::uuid FOR UPDATE`;
      const [production, screen] = await Promise.all([
        tx.production.findUnique({ where: { id: show.productionId }, select: { title: true, runtimeMinutes: true } }),
        tx.auditorium.findUnique({ where: { id: show.auditoriumId }, select: { name: true, seats: { select: { id: true, seatType: true } } } }),
      ]);
      if (!production || !screen) throw new AdminError("That title or screen no longer exists.");
      const endsAt = new Date(startsAt.getTime() + production.runtimeMinutes * 60_000);

      const clash = await tx.performance.findFirst({
        where: { auditoriumId: show.auditoriumId, status: "SCHEDULED", startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        select: { startsAt: true, production: { select: { title: true } } },
      });
      if (clash) throw new AdminError(`${screen.name} is already showing ${clash.production.title} at ${formatTime(clash.startsAt)} on ${formatDate(clash.startsAt)}.`);

      await tx.performance.create({
        data: {
          productionId: show.productionId,
          auditoriumId: show.auditoriumId,
          startsAt,
          endsAt,
          performanceSeats: { createMany: { data: screen.seats.map((seat) => ({ seatId: seat.id, unitPrice: prices[seat.seatType] ?? show.standardPrice })) } },
        },
      });
      return `Show added: ${production.title}, ${formatDate(startsAt)} at ${formatTime(startsAt)}.`;
    });
  });
}

export async function deleteShow(form: FormData) {
  return run("/admin/shows", async () => {
    const performanceId = id.parse(form.get("id"));
    // ponytail: no "cancel show with refunds"; shows that have any booking simply can't be deleted.
    if (await db.reservation.count({ where: { performanceId } })) throw new AdminError("This show already has bookings, so it can't be deleted.");
    const show = await db.performance.delete({ where: { id: performanceId }, select: { startsAt: true, production: { select: { title: true } } } });
    return `Show deleted: ${show.production.title}, ${formatDate(show.startsAt)} at ${formatTime(show.startsAt)}.`;
  });
}
