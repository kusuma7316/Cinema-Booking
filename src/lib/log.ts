import "server-only";

// Server errors are logged as name + code + the first line of the message only. Prisma's full error text
// repeats the query's arguments (emails, password hashes, tokens), which must never reach log storage.
export function logError(context: string, error: unknown) {
  const err = error as { name?: string; code?: string; message?: string };
  const firstLine = typeof err?.message === "string" ? err.message.trim().split("\n")[0].slice(0, 200) : String(error);
  console.error(`[${context}]`, JSON.stringify({ name: err?.name ?? "Error", code: err?.code, message: firstLine }));
}
