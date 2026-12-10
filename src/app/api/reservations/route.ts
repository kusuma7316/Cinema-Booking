import { getCurrentCustomer } from "@/lib/auth";
import { logError } from "@/lib/log";
import { BookingError, createReservation, reservationRequestSchema } from "@/lib/reservations";

export async function POST(request: Request) {
  const customer = await getCurrentCustomer();
  if (!customer) return Response.json({ error: "Please sign in to book seats." }, { status: 401 });
  if (!customer.emailVerifiedAt) return Response.json({ error: "Please confirm your email address before booking. Check your inbox for the link." }, { status: 403 });

  const body = await request.json().catch(() => null);
  const parsed = reservationRequestSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json({ error: "Please check your booking details.", issues: parsed.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) }, { status: 400 });
  }

  try {
    const { created, reservation } = await createReservation(parsed.data, customer.id);
    return Response.json({ data: reservation }, { status: created ? 201 : 200 });
  } catch (error) {
    if (error instanceof BookingError) return Response.json({ error: error.message }, { status: error.status });
    logError("reservation", error);
    return Response.json({ error: "We couldn't complete your reservation. Please try again." }, { status: 500 });
  }
}
