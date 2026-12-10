import { getSeatStatuses } from "@/lib/reservations";

// Polled by the seat map so seats taken by other customers disappear without a reload.
export async function GET(_request: Request, { params }: RouteContext<"/api/performances/[performanceId]/seats">) {
  const seats = await getSeatStatuses((await params).performanceId);
  if (!seats) return Response.json({ error: "Performance not found." }, { status: 404 });
  return Response.json({ data: seats }, { headers: { "Cache-Control": "no-store" } });
}
