import { getCurrentCustomer } from "@/lib/auth";
import { BookingError, payReservation, paymentRequestSchema } from "@/lib/reservations";

export async function POST(request: Request) {
  const customer = await getCurrentCustomer();
  if (!customer) return Response.json({ error: "Please sign in to pay." }, { status: 401 });

  const body = await request.json().catch(() => null);
  const parsed = paymentRequestSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json({ error: "Invalid payment request.", issues: parsed.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) }, { status: 400 });
  }

  try {
    return Response.json({ data: await payReservation(parsed.data, customer.id) });
  } catch (error) {
    if (error instanceof BookingError) return Response.json({ error: error.message }, { status: error.status });
    console.error("Payment failed", error);
    return Response.json({ error: "We couldn't process your payment. Please try again." }, { status: 500 });
  }
}
