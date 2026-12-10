import "server-only";

import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { appUrl, sendPasswordResetEmail, sendVerificationEmail } from "@/lib/mail";

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const SESSION_COOKIE = "cb_session";
const SESSION_DAYS = 30;

export const registerSchema = z.object({
  displayName: z.string().trim().min(1, "Enter your name.").max(100),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password.").max(200),
});

// Passwords: scrypt with a per-user random salt, stored as "scrypt$<salt>$<hash>".
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string | null) {
  const [scheme, salt, hash] = stored?.split("$") ?? [];
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(password, Buffer.from(salt, "base64url"), expected.length);
  return timingSafeEqual(actual, expected);
}

// Sessions: a random token in an httpOnly cookie; the database only ever stores its SHA-256 hash.
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function startSession(customerId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.session.deleteMany({ where: { customerId, expiresAt: { lt: new Date() } } }); // prune this customer's stale sessions
  await db.session.create({ data: { customerId, tokenHash: hashToken(token), expiresAt } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  store.delete(SESSION_COOKIE);
}

export async function getCurrentCustomer() {
  // The session lookup is per request by nature; without this, Next.js may try to prerender the query
  // (Prisma reads the clock internally) and reports "unstable value new Date()".
  await connection();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { expiresAt: true, customer: { select: { id: true, displayName: true, email: true, emailVerifiedAt: true } } },
  });
  return session && session.expiresAt > new Date() ? session.customer : null;
}

// ---- Sign-in attempt limits ----
// 5 failures for one email, or 50 from one address, within 15 minutes locks sign-in for that email/address.
// The lock is checked before the password, and the reply is identical whether or not the account exists.
export const LOGIN_LIMITS = { perEmail: 5, perIp: 50, windowMinutes: 15 };
export const LOCKED_MESSAGE = `Too many sign-in attempts. For your security, please wait ${LOGIN_LIMITS.windowMinutes} minutes or reset your password.`;

// ponytail: trusts x-forwarded-for; behind a real proxy, read the client IP the proxy sets instead.
export const clientIp = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

export async function signInLocked(email: string, ip: string) {
  const since = new Date(Date.now() - LOGIN_LIMITS.windowMinutes * 60_000);
  const [byEmail, byIp] = await Promise.all([
    db.loginAttempt.count({ where: { email, createdAt: { gt: since } } }),
    // Without a known client address every visitor would share one bucket, letting anyone lock out everyone.
    ip === "unknown" ? 0 : db.loginAttempt.count({ where: { ip, createdAt: { gt: since } } }),
  ]);
  return byEmail >= LOGIN_LIMITS.perEmail || byIp >= LOGIN_LIMITS.perIp;
}

export async function recordFailedSignIn(email: string, ip: string) {
  await db.loginAttempt.create({ data: { email, ip } });
  // Attempts only matter for the lockout window; drop anything older than a day.
  await db.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } });
}
export const clearFailedSignIns = (email: string) => db.loginAttempt.deleteMany({ where: { email } });

// Only same-site paths are allowed as a post-login destination (no open redirects).
export const safeNextPath = (next: string | undefined | null) => (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/productions");

// ---- Email links: verification and password reset ----
type Purpose = "VERIFY_EMAIL" | "RESET_PASSWORD";
const TOKEN_TTL_MS: Record<Purpose, number> = { VERIFY_EMAIL: 24 * 3_600_000, RESET_PASSWORD: 3_600_000 };
const RESEND_COOLDOWN_MS = 60_000; // stops the forms being used to flood someone's inbox

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
});

async function issueToken(customerId: string, purpose: Purpose) {
  await db.authToken.deleteMany({ where: { customerId, OR: [{ usedAt: { not: null } }, { expiresAt: { lt: new Date() } }] } });
  const token = randomBytes(32).toString("base64url");
  await db.authToken.create({ data: { customerId, purpose, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TOKEN_TTL_MS[purpose]) } });
  return token;
}

const sentRecently = async (customerId: string, purpose: Purpose) =>
  Boolean(await db.authToken.findFirst({ where: { customerId, purpose, createdAt: { gt: new Date(Date.now() - RESEND_COOLDOWN_MS) } }, select: { id: true } }));

/** Sends a verification link unless one went out in the last minute. Returns false when throttled. */
export async function sendVerification(customer: { id: string; email: string; displayName: string }, next = "/productions") {
  if (await sentRecently(customer.id, "VERIFY_EMAIL")) return false;
  const token = await issueToken(customer.id, "VERIFY_EMAIL");
  await sendVerificationEmail(customer.email, customer.displayName, appUrl(`/verify-email?token=${token}&next=${encodeURIComponent(safeNextPath(next))}`));
  return true;
}

/** Sends a reset link if the account exists and has a password. Callers must answer the same way either way. */
export async function sendPasswordReset(email: string) {
  const customer = await db.customer.findUnique({ where: { email }, select: { id: true, email: true, displayName: true, passwordHash: true } });
  if (!customer?.passwordHash || (await sentRecently(customer.id, "RESET_PASSWORD"))) return;
  const token = await issueToken(customer.id, "RESET_PASSWORD");
  await sendPasswordResetEmail(customer.email, customer.displayName, appUrl(`/reset-password?token=${token}`));
}

/** True when a link is still usable, without using it up (for showing the reset form). */
export async function tokenIsValid(token: string, purpose: Purpose) {
  const row = await db.authToken.findUnique({ where: { tokenHash: hashToken(token) }, select: { purpose: true, usedAt: true, expiresAt: true } });
  return Boolean(row && row.purpose === purpose && !row.usedAt && row.expiresAt > new Date());
}

// Atomic single use: the UPDATE only matches an unused, unexpired token, so a link can't be used twice even concurrently.
async function consumeToken(client: Pick<typeof db, "$queryRaw">, token: string, purpose: Purpose) {
  const [row] = await client.$queryRaw<{ customer_id: string }[]>`
    UPDATE auth_tokens SET used_at = now()
    WHERE token_hash = ${hashToken(token)} AND purpose = ${purpose}::"AuthTokenPurpose" AND used_at IS NULL AND expires_at > now()
    RETURNING customer_id::text`;
  return row?.customer_id ?? null;
}

export async function verifyEmail(token: string) {
  return db.$transaction(async (tx) => {
    const customerId = await consumeToken(tx, token, "VERIFY_EMAIL");
    if (!customerId) return false;
    await tx.customer.updateMany({ where: { id: customerId, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } });
    await tx.authToken.updateMany({ where: { customerId, purpose: "VERIFY_EMAIL", usedAt: null }, data: { usedAt: new Date() } });
    return true;
  });
}

/** Sets a new password, signs out every existing session, and returns the customer to sign in as. */
export async function resetPassword(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  return db.$transaction(async (tx) => {
    const customerId = await consumeToken(tx, token, "RESET_PASSWORD");
    if (!customerId) return null;
    // Opening the emailed link proves the inbox is theirs, so this also verifies the address.
    await tx.customer.update({ where: { id: customerId }, data: { passwordHash } });
    await tx.customer.updateMany({ where: { id: customerId, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } });
    await tx.authToken.updateMany({ where: { customerId, purpose: "RESET_PASSWORD", usedAt: null }, data: { usedAt: new Date() } });
    await tx.session.deleteMany({ where: { customerId } });
    const { email } = await tx.customer.findUniqueOrThrow({ where: { id: customerId }, select: { email: true } });
    await tx.loginAttempt.deleteMany({ where: { email } }); // a successful reset lifts any lockout
    return customerId;
  });
}
