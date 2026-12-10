import { getCurrentCustomer } from "@/lib/auth";
import { BookingError, cancelReservation } from "@/lib/reservations";

export async function POST(_request: Request, { params }: RouteContext<"/api/reservations/[reservationId]/cancel">) {
  const customer = await getCurrentCustomer();
  if (!customer) return Response.json({ error: "Please sign in." }, { status: 401 });

  try {
    return Response.json({ data: await cancelReservation((await params).reservationId, customer.id) });
  } catch (error) {
    if (error instanceof BookingError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
