import { clearFailedSignIns, clientIp, hashPassword, LOCKED_MESSAGE, loginSchema, recordFailedSignIn, signInLocked, startSession, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";

// Compared against when the email is unknown, so both failures take the same time.
const dummyHash = hashPassword("timing-equaliser");

export async function POST(request: Request) {
  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Check your details." }, { status: 400 });

  const { email, password } = parsed.data;
  const ip = clientIp(request);
  // Checked before the password: during a lockout, even the right password gets the same answer.
  if (await signInLocked(email, ip)) return Response.json({ error: LOCKED_MESSAGE }, { status: 429, headers: { "Retry-After": "900" } });

  const customer = await db.customer.findUnique({ where: { email }, select: { id: true, displayName: true, passwordHash: true } });
  const valid = await verifyPassword(password, customer?.passwordHash ?? (await dummyHash));
  if (!customer?.passwordHash || !valid) {
    await recordFailedSignIn(email, ip);
    return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
  }

  await clearFailedSignIns(email);
  await startSession(customer.id);
  return Response.json({ data: { id: customer.id, displayName: customer.displayName } });
}
