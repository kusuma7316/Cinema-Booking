import { resetPassword, resetPasswordSchema, startSession } from "@/lib/auth";

export async function POST(request: Request) {
  const parsed = resetPasswordSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Check your details." }, { status: 400 });

  const customerId = await resetPassword(parsed.data.token, parsed.data.password);
  if (!customerId) return Response.json({ error: "This reset link has expired or has already been used. Request a new one." }, { status: 400 });

  // Every old session was signed out by the reset; start a fresh one for this browser.
  await startSession(customerId);
  return Response.json({ data: { reset: true } });
}
