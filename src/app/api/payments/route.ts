import { BookingError, payReservation, paymentRequestSchema } from "@/lib/reservations";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = paymentRequestSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json({ error: "Invalid payment request.", issues: parsed.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) }, { status: 400 });
  }

  try {
    return Response.json({ data: await payReservation(parsed.data) });
  } catch (error) {
    if (error instanceof BookingError) return Response.json({ error: error.message }, { status: error.status });
    console.error("Payment failed", error);
    return Response.json({ error: "We couldn't process your payment. Please try again." }, { status: 500 });
  }
}
