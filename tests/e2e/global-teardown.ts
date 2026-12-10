import { cleanup, closeDb } from "./helpers";

export default async function globalTeardown() {
  await cleanup();
  await closeDb();
}
