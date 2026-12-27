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
import { eq, inArray } from "drizzle-orm";
import type { Auth } from "../src/server/auth";
import { database, migrate } from "../src/server/db";
import { dispatchConfig, phoneHash } from "../src/server/dispatch";
import { dndNumbers, reconcile } from "../src/server/reconcile";
import { calls, dispatchSuppressions, surveysTable, syncState, user } from "../src/server/schema";
import { surveys } from "../src/server/surveys";

test("DND imports handle CSV quotes and reject an incomplete export", () => {
  expect([
    ...dndNumbers(
      'phone_number,reason,created_by,created_at\r\n"+15550100123","stop, now\nand always",,\r\n+15550100123,,,""\r\n',
    ),
  ]).toEqual(["+15550100123"]);
  for (const input of [
    "",
    "oops",
    "phone_number\ninvalid",
    'phone_number,reason\n+15550100123,"unfinished',
  ])
    expect(() => dndNumbers(input)).toThrow();
});
test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a lost callback is repaired once, failed pages preserve the cursor and out-of-scope records are ignored",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const ownerId = crypto.randomUUID(),
      surveyId = crypto.randomUUID(),
      id = crypto.randomUUID(),
      attempt = crypto.randomUUID();
    const env = {
      LIVE_CALLS: "true",
      BOLI_OPERATOR_ID: ownerId,
      SARVAM_DISPATCH_KEY: crypto.randomUUID(),
      SARVAM_DND_SYNC: "true",
      PUBLIC_URL: "https://boli.test",
      SARVAM_APP_ID: "agent",
      SARVAM_APP_VERSION: "2",
      SARVAM_API_KEY: "fixture",
      SARVAM_ORG_ID: "org",
      SARVAM_WORKSPACE_ID: "workspace",
      SARVAM_AGENT_PHONE: "+15550100000",
      SARVAM_CONNECTION_ID: "conn",
    };
    const config = dispatchConfig(env);
    if (!config) throw new Error("Missing config");
    try {
      await migrate(db);
      await db.delete(syncState).where(inArray(syncState.scope, ["analytics", "dnd"]));
      await db
        .insert(user)
        .values({ id: ownerId, email: `${ownerId}@example.com`, name: "Read test" });
      await db.insert(surveysTable).values({
        ownerId,
        id: surveyId,
        title: "Read test",
        language: "English",
        questions: ["What did you notice?"],
      });
      const now = new Date();
      await db.insert(calls).values({
        surveyId,
        id,
        attemptId: attempt,
        mode: "phone",
        status: "submitted",
        createdAt: new Date(now.getTime() - 1000),
      });
      const fixture = {
        attempt_id: attempt,
        app_version: 2,
        interaction_id: "interaction",
        end_datetime: now.toISOString().slice(0, 19),
        duration_in_seconds: 13.1,
        connectivity_status: "connected",
        campaign_id: "provider-internal",
        channel_direction: "outbound",
        channel_type: "v2v",
        is_debug_call: 0,
        language_name: "Hindi",
        agent_variables: { survey_answers: JSON.stringify({ answer_1: "Good" }) },
      };
      const samples = [
        { ...fixture, channel_direction: "inbound" },
        { ...fixture, is_debug_call: 1 },
        fixture,
      ];
      let fail = true;
      const read = async (url: URL, options: RequestInit) => {
        expect(options.method).toBe("GET");
        expect(url.host).toBe("apps.sarvam.ai");
        const offset = Number(url.searchParams.get("offset"));
        if (fail && offset === 2)
          return new Response("", { status: 429, headers: { "Retry-After": "120" } });
        return Response.json({
          items: [samples[offset]],
          offset,
          total: samples.length,
          next_page_uri: "https://other.test/",
        });
      };
      const state = async () =>
        (await db.select().from(syncState).where(eq(syncState.scope, "analytics")))[0];
      expect(await reconcile(db, env, "analytics", config, read, now)).toBe(false);
      expect((await state())?.cursor).toBeNull();
      expect((await state())?.nextAt.getTime()).toBeGreaterThanOrEqual(now.getTime() + 120000);
      expect((await db.select().from(calls).where(eq(calls.id, id)))[0]?.status).toBe("submitted");
      fail = false;
      const retry = new Date(now.getTime() + 130000);
      const poll = () => reconcile(db, env, "analytics", config, read, retry);
      expect((await Promise.all([poll(), poll()])).filter(Boolean)).toHaveLength(1);
      expect((await state())?.cursor?.getTime()).toBe(retry.getTime());
      await db.insert(calls).values(
        Array.from({ length: 101 }, () => ({
          surveyId,
          id: crypto.randomUUID(),
          mode: "phone" as const,
          status: "busy" as const,
        })),
      );
      let actor = ownerId;
      const api = surveys(
        db,
        { api: { getSession: async () => ({ user: { id: actor } }) } } as unknown as Auth,
        env.PUBLIC_URL,
      );
      const status = () => api.request(`/workspace/calls/${id}`);
      expect(await (await status()).json()).toMatchObject({
        id,
        answers: ["Good"],
        quality: "complete",
        spokenLanguage: "Hindi",
        durationSeconds: 13,
      });
      actor = crypto.randomUUID();
      expect((await status()).status).toBe(404);
      const download = async () => new Response("phone_number,reason\n+15550100123,stop");
      expect(await reconcile(db, env, "dnd", config, download, now)).toBe(true);
      expect(
        await db
          .select()
          .from(dispatchSuppressions)
          .where(eq(dispatchSuppressions.ownerId, ownerId)),
      ).toMatchObject([{ phoneHash: phoneHash(config, "+15550100123") }]);
    } finally {
      await db.delete(syncState).where(inArray(syncState.scope, ["analytics", "dnd"]));
      await db.delete(dispatchSuppressions).where(eq(dispatchSuppressions.ownerId, ownerId));
      await db.delete(calls).where(eq(calls.surveyId, surveyId));
      await db.delete(surveysTable).where(eq(surveysTable.id, surveyId));
      await db.delete(user).where(eq(user.id, ownerId));
      await db.$client.close();
    }
  },
);
