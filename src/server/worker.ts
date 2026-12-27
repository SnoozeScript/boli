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

import { campaignClient } from "./campaigns";
import { database, migrate } from "./db";
import { dispatchConfig } from "./dispatch";
import { expireDispatch, runDispatch } from "./dispatch-worker";
import { cleanup, reconcile } from "./reconcile";
import { sarvam } from "./sarvam";
import { syncState } from "./schema";

const env = process.env;
const config = dispatchConfig(env);
const dial = sarvam(env);
const client = campaignClient(env);
const db = database();
await migrate(db);
let stopping = false;
process.once("SIGTERM", () => {
  stopping = true;
});
process.once("SIGINT", () => {
  stopping = true;
});

async function heartbeat() {
  const cursor = new Date();
  await db
    .insert(syncState)
    .values({ scope: "worker", cursor })
    .onConflictDoUpdate({ target: syncState.scope, set: { cursor, lastError: null } });
  await Bun.write("/tmp/boli-worker", cursor.toISOString());
}

async function loop(name: string, task: () => Promise<unknown>, ms: number) {
  while (!stopping) {
    try {
      await task();
    } catch {
      console.warn("Worker task failed", name);
    }
    const until = Date.now() + ms;
    while (!stopping && Date.now() < until)
      await Bun.sleep(Math.min(1000, Math.max(1, until - Date.now())));
  }
}

await heartbeat();
await Promise.all([
  loop(
    "outbound",
    async () => {
      if (config && dial && client) await runDispatch(db, config, dial, client);
    },
    1000,
  ),
  loop("heartbeat", heartbeat, 15000),
  loop("dnd", () => reconcile(db, env, "dnd", config), 15000),
  loop("analytics", () => reconcile(db, env, "analytics", config), 30000),
  loop("expiry", () => expireDispatch(db), 30000),
  loop("retention", () => cleanup(db), 60 * 60000),
]);
await db.$client.close();
