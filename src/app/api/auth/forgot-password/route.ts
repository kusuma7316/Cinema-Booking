import { z } from "zod";

import { sendPasswordReset } from "@/lib/auth";
import { logError } from "@/lib/log";

const schema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")) });

// Same answer whether or not the address has an account, so this can't be used to discover customers.
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Enter a valid email address." }, { status: 400 });
  await sendPasswordReset(parsed.data.email).catch((error) => logError("password-reset-email", error));
  return Response.json({ data: { message: "If an account exists for that email, we've sent a link to reset the password." } });
}
