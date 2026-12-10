import { getCurrentCustomer, safeNextPath, sendVerification } from "@/lib/auth";
import { logError } from "@/lib/log";

export async function POST(request: Request) {
  const customer = await getCurrentCustomer();
  if (!customer) return Response.json({ error: "Please sign in." }, { status: 401 });
  if (customer.emailVerifiedAt) return Response.json({ data: { alreadyVerified: true } });

  const next = safeNextPath((await request.json().catch(() => null))?.next);
  try {
    if (!(await sendVerification(customer, next))) {
      return Response.json({ error: "We sent an email less than a minute ago. Please check your inbox, or wait a moment and try again." }, { status: 429 });
    }
  } catch (error) {
    logError("verification-email", error);
    return Response.json({ error: "We couldn't send the email just now. Please try again in a few minutes." }, { status: 503 });
  }
  return Response.json({ data: { sent: true } });
}
