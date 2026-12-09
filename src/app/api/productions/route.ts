import { ProductionType } from "../../../../generated/prisma/client";
import { db } from "@/lib/db";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim();
  const type = searchParams.get("type");

  const productions = await db.production.findMany({
    where: {
      active: true,
      ...(search ? { title: { contains: search, mode: "insensitive" } } : {}),
      ...(type === ProductionType.FILM || type === ProductionType.THEATRE ? { productionType: type } : {}),
    },
    include: {
      _count: { select: { performances: true } },
    },
    orderBy: { title: "asc" },
  });

  return Response.json({ data: productions });
}
