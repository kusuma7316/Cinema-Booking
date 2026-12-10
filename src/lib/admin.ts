import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { put } from "@vercel/blob";
import { notFound, redirect } from "next/navigation";

import { getCurrentCustomer } from "@/lib/auth";

// Admins are the verified accounts whose email is listed in ADMIN_EMAILS (comma-separated).
// ponytail: env list, not a roles table; add an is_admin column when admins need managing from the site.
const adminEmails = () => (process.env.ADMIN_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);

export const isAdmin = (customer: { email: string; emailVerifiedAt: Date | null } | null) =>
  Boolean(customer?.emailVerifiedAt && adminEmails().includes(customer.email.toLowerCase()));

/** Every admin page and action calls this first: actions are public POST endpoints, a page guard alone isn't enough. */
export async function requireAdmin() {
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/login?next=/admin");
  if (!isAdmin(customer)) notFound(); // non-admins can't tell the area exists
  return customer;
}

export class AdminError extends Error {}

// SVG is left out on purpose: it can carry script.
const POSTER_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const MAX_POSTER_MB = 4; // Vercel functions accept request bodies up to 4.5 MB

/** Stores a poster and returns its public URL: Vercel Blob when configured, else public/uploads for local development. */
export async function savePoster(file: File) {
  const extension = POSTER_TYPES[file.type];
  if (!extension) throw new AdminError("The poster must be a JPG, PNG or WebP image.");
  if (file.size > MAX_POSTER_MB * 1_000_000) throw new AdminError(`The poster must be smaller than ${MAX_POSTER_MB} MB.`);
  const name = `posters/${randomUUID()}.${extension}`;

  if (process.env.BLOB_READ_WRITE_TOKEN) return (await put(name, file, { access: "public", contentType: file.type })).url;
  if (process.env.VERCEL) throw new AdminError("Poster storage isn't set up. In Vercel, open Storage, create a Blob store and connect it to this project.");

  await mkdir("public/uploads/posters", { recursive: true });
  await writeFile(`public/uploads/${name}`, Buffer.from(await file.arrayBuffer()));
  return `/uploads/${name}`;
}
