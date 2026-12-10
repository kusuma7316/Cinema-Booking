import { hashPassword, registerSchema, safeNextPath, sendVerification, startSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { logError } from "@/lib/log";

const EXISTS = "An account with this email already exists. Sign in instead.";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Check your details.", issues: parsed.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) }, { status: 400 });
  }

  const { displayName, email, password } = parsed.data;
  const passwordHash = await hashPassword(password);
  const select = { id: true, displayName: true, email: true } as const;

  let customer;
  // Guest checkouts from before accounts existed left customers without a password: registering claims that record.
  // The claimer still has to verify the email before any booking is visible, so this can't expose someone else's bookings.
  const claimed = await db.customer.updateMany({ where: { email, passwordHash: null }, data: { displayName, passwordHash } });
  if (claimed.count) {
    customer = await db.customer.findUniqueOrThrow({ where: { email }, select });
  } else {
    if (await db.customer.findUnique({ where: { email }, select: { id: true } })) return Response.json({ error: EXISTS }, { status: 409 });
    try {
      customer = await db.customer.create({ data: { displayName, email, passwordHash }, select });
    } catch (error) {
      // Two sign-ups for the same email at once: the unique index rejects the second.
      if ((error as { code?: string }).code === "P2002") return Response.json({ error: EXISTS }, { status: 409 });
      throw error;
    }
  }

  await startSession(customer.id);
  // A mail outage shouldn't lose the account: the customer can resend from the verify page.
  await sendVerification(customer, safeNextPath(body?.next)).catch((error) => logError("verification-email", error));
  return Response.json({ data: { id: customer.id, displayName: customer.displayName, emailVerified: false } }, { status: 201 });
}
