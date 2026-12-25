import { readdir } from "node:fs/promises";
import { SQL } from "bun";

export function database(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is required");
  return new SQL(url, { max: 8, connectionTimeout: 5 });
}

export async function migrate(db: SQL) {
  const dir = new URL("../../db/migrations/", import.meta.url);
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  await db.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(2189911)`;
    await tx`CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`;
    for (const name of files) {
      if ((await tx`SELECT 1 FROM migrations WHERE name = ${name}`).length) continue;
      await tx.unsafe(await Bun.file(new URL(name, dir)).text());
      await tx`INSERT INTO migrations (name) VALUES (${name})`;
    }
  });
}

if (import.meta.main) {
  const db = database();
  try {
    await migrate(db);
  } finally {
    await db.close();
  }
}
