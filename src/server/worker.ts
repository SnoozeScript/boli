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

import { and, eq, gt, inArray, lte, ne, or } from "drizzle-orm";
import { indexCaptured, languageBackfill, syncCallMedia } from "./call-media";
import { campaignClient } from "./campaigns";
import { database, migrate } from "./db";
import { dispatchConfig } from "./dispatch";
import { expireDispatch, runDispatch } from "./dispatch-worker";
import { cleanup, reconcile } from "./reconcile";
import { sarvam } from "./sarvam";
import {
  dispatchInvitations as invites,
  dispatchJobs as jobs,
  syncState,
  voiceProfiles,
} from "./schema";
import { voiceEnvironment } from "./voice-profile";

const env = process.env;
const managed = env.BOLI_OPERATOR_ID ? env : {};
const config = dispatchConfig(managed);
const dial = sarvam(managed);
const client = campaignClient(managed);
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

// Load the latest route for the owner of each due job. Personal routes never
// fall back to the deployment key, even when a profile cannot be decrypted.
async function personal(task: "outbound" | "dnd" | "analytics") {
  if (env.LIVE_CALLS !== "true") return;
  const now = new Date();
  const profiles = await db
    .select()
    .from(voiceProfiles)
    .where(
      and(
        config ? ne(voiceProfiles.userId, config.ownerId) : undefined,
        task === "outbound"
          ? inArray(
              voiceProfiles.userId,
              db
                .select({ uid: jobs.ownerId })
                .from(jobs)
                .where(
                  or(
                    inArray(
                      jobs.id,
                      db
                        .select({ id: invites.jobId })
                        .from(invites)
                        .where(lte(invites.retryAt, now)),
                    ),
                    and(eq(jobs.state, "queued"), lte(jobs.dueAt, now)),
                    and(inArray(jobs.state, ["leased", "sending"]), lte(jobs.leaseUntil, now)),
                  ),
                ),
            )
          : or(
              gt(voiceProfiles.updatedAt, new Date(Date.now() - 86400000)),
              inArray(
                voiceProfiles.userId,
                db
                  .select({ uid: jobs.ownerId })
                  .from(jobs)
                  .where(gt(jobs.end, new Date(Date.now() - 3 * 86400000))),
              ),
            ),
      ),
    );
  for (const profile of profiles) {
    if (stopping) return;
    try {
      const route = voiceEnvironment(profile, env);
      const settings = dispatchConfig(route);
      if (!settings) continue;
      if (task === "outbound") {
        const send = sarvam(route),
          batch = campaignClient(route);
        if (send && batch) await runDispatch(db, settings, send, batch);
      } else await reconcile(db, route, task, settings);
    } catch {
      console.warn("Personal voice connection unavailable", task);
    }
  }
}
async function mediaEnvironment(uid: string) {
  if (uid === env.BOLI_OPERATOR_ID) return env;
  const [profile] = await db.select().from(voiceProfiles).where(eq(voiceProfiles.userId, uid));
  return profile ? voiceEnvironment(profile, env) : undefined;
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
  loop("personal outbound", () => personal("outbound"), 1000),
  loop("personal dnd", () => personal("dnd"), 15000),
  loop("personal analytics", () => personal("analytics"), 30000),
  loop(
    "call media",
    async () => {
      for (let n = 0; n < 20 && !stopping; n++)
        if (!(await syncCallMedia(db, env.SARVAM_DISPATCH_KEY, mediaEnvironment))) break;
    },
    10000,
  ),
  loop("saved call languages", languageBackfill(db, env.SARVAM_DISPATCH_KEY), 10000),
  loop("index captured", () => indexCaptured(db, env.SARVAM_DISPATCH_KEY), 60000),
  loop("heartbeat", heartbeat, 15000),
  loop("dnd", () => reconcile(db, env, "dnd", config), 15000),
  loop("analytics", () => reconcile(db, env, "analytics", config), 30000),
  loop("expiry", () => expireDispatch(db), 30000),
  loop("retention", () => cleanup(db), 60 * 60000),
]);
await db.$client.close();
