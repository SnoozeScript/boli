import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate as apply } from "drizzle-orm/bun-sql/migrator";
import * as schema from "./schema";

export function database(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is required");
  return drizzle({ client: new SQL(url, { max: 8, connectionTimeout: 5 }), schema });
}
export type Database = ReturnType<typeof database>;

export async function migrate(db: Database) {
  // Hold a lock on a separate connection while Drizzle applies its own transaction.
  await db.$client.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(2189911)`;
    await apply(db, { migrationsFolder: "db/migrations" });
  });
}
if (import.meta.main) {
  const db = database();
  try {
    await migrate(db);
  } finally {
    await db.$client.close();
  }
}
