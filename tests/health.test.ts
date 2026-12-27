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

import { expect, test } from "bun:test";
import { createApp } from "../src/server/app";
import type { Database } from "../src/server/db";
import { database, migrate } from "../src/server/db";

test("readiness returns 503 on database failure", async () => {
  const app = createApp({
    select: () => {
      throw new Error("offline");
    },
  } as unknown as Database);
  const res = await app.request("/api/health");
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ status: "unavailable" });
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "migration is repeatable and health queries Postgres",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await db.$client`CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`;
      await migrate(db);
      await migrate(db);
      const app = createApp(db);
      const res = await app.request("/api/health");
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ status: "ready" });
      expect((await app.request("/.env")).status).toBe(404);
    } finally {
      await db.$client.close();
    }
  },
);
