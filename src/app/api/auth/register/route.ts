import { hashPassword, registerSchema, startSession } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(request: Request) {
  const parsed = registerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Check your details.", issues: parsed.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) }, { status: 400 });
  }

  const { displayName, email, password } = parsed.data;
  const passwordHash = await hashPassword(password);

  // Guest checkouts from before accounts existed left customers without a password: registering claims that record.
  // ponytail: no email verification anywhere yet; add a verification email before trusting addresses for anything sensitive.
  const claimed = await db.customer.updateMany({ where: { email, passwordHash: null }, data: { displayName, passwordHash } });
  if (claimed.count) {
    const customer = await db.customer.findUniqueOrThrow({ where: { email }, select: { id: true, displayName: true } });
    await startSession(customer.id);
    return Response.json({ data: customer }, { status: 201 });
  }
  if (await db.customer.findUnique({ where: { email }, select: { id: true } })) {
    return Response.json({ error: "An account with this email already exists. Sign in instead." }, { status: 409 });
  }

  try {
    const customer = await db.customer.create({ data: { displayName, email, passwordHash }, select: { id: true, displayName: true } });
    await startSession(customer.id);
    return Response.json({ data: customer }, { status: 201 });
  } catch (error) {
    // Two sign-ups for the same email at once: the unique index rejects the second.
    if ((error as { code?: string }).code === "P2002") return Response.json({ error: "An account with this email already exists. Sign in instead." }, { status: 409 });
    throw error;
  }
}
