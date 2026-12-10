import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client";

// In development the client is kept on globalThis so hot reloads don't open new connection pools.
// It's cached together with the PrismaClient class that built it: after `prisma generate` the class changes,
// so a stale client (one that doesn't know new columns) is replaced instead of reused until a restart.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; prismaClass?: unknown };

if (globalForPrisma.prisma && globalForPrisma.prismaClass !== PrismaClient) {
  void globalForPrisma.prisma.$disconnect();
  globalForPrisma.prisma = undefined;
}

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  // PRISMA_QUERY_LOG=1 prints each SQL statement (used to count queries per page in the performance audit).
  return new PrismaClient({ adapter: new PrismaPg(connectionString), log: process.env.PRISMA_QUERY_LOG ? ["query"] : [] });
}

export const db = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
  globalForPrisma.prismaClass = PrismaClient;
}
