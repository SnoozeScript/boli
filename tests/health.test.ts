import { expect, test } from "bun:test";
import type { SQL } from "bun";
import { createApp } from "../src/server/app";
import { database, migrate } from "../src/server/db";

test("readiness returns 503 on database failure", async () => {
  const app = createApp((async () => {
    throw new Error("offline");
  }) as unknown as SQL);
  const res = await app.request("/api/health");
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ status: "unavailable" });
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "migration is repeatable and health queries Postgres",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      await migrate(db);
      const app = createApp(db);
      const res = await app.request("/api/health");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ready" });
      expect((await app.request("/.env")).status).toBe(404);
    } finally {
      await db.close();
    }
  },
);
