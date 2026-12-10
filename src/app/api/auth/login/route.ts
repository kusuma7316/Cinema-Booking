import { hashPassword, loginSchema, startSession, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";

// Compared against when the email is unknown, so both failures take the same time.
const dummyHash = hashPassword("timing-equaliser");

// ponytail: no attempt throttling; add per-email/IP rate limiting before this faces the internet.
export async function POST(request: Request) {
  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Check your details." }, { status: 400 });

  const customer = await db.customer.findUnique({ where: { email: parsed.data.email }, select: { id: true, displayName: true, passwordHash: true } });
  const valid = await verifyPassword(parsed.data.password, customer?.passwordHash ?? (await dummyHash));
  if (!customer?.passwordHash || !valid) return Response.json({ error: "Email or password is incorrect." }, { status: 401 });

  await startSession(customer.id);
  return Response.json({ data: { id: customer.id, displayName: customer.displayName } });
}
