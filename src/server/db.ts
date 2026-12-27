/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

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
