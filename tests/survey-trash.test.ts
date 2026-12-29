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
import { eq } from "drizzle-orm";
import { blank } from "../src/builder";
import { workspaceTools } from "../src/server/assistant-tools";
import type { Auth } from "../src/server/auth";
import { campaignClient } from "../src/server/campaigns";
import { database, migrate } from "../src/server/db";
import { callMedia, calls, campaigns, dispatchJobs, user } from "../src/server/schema";
import { surveys } from "../src/server/surveys";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only the owner can trash and restore a multilingual survey, without losing call history",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const owner = crypto.randomUUID();
    const other = crypto.randomUUID();
    const origin = "https://boli.example";
    let uid: string = owner;
    const auth = {
      api: { getSession: async () => (uid ? { user: { id: uid } } : null) },
    } as unknown as Auth;
    let attempts = 0;
    const unexpectedCall = async () => {
      attempts++;
      throw Error("Unexpected provider request");
    };
    const client = campaignClient(
      {
        LIVE_CALLS: "true",
        PUBLIC_URL: origin,
        SARVAM_ORG_ID: "org",
        SARVAM_WORKSPACE_ID: "workspace",
        SARVAM_APP_ID: "agent",
        SARVAM_APP_VERSION: "1",
        SARVAM_AGENT_PHONE: "+12025550100",
        SARVAM_CONNECTION_ID: "line",
        SARVAM_API_KEY: "test",
      },
      unexpectedCall,
    );
    const api = surveys(db, auth, origin, unexpectedCall, owner, undefined, client);
    const read = async (path = "data") => (await api.request(`/workspace/${path}`)).json();
    const post = (path: string, body: object = {}, from = origin) =>
      api.request(`/workspace/surveys${path}`, {
        method: "POST",
        headers: { Origin: from, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    try {
      await migrate(db);
      await db
        .insert(user)
        .values([owner, other].map((id) => ({ id, name: "QA", email: `${id}@example.test` })));
      const hindi = { title: "सुझाव", language: "Hindi", fields: [blank("आपका सुझाव?", "q1")] };
      const created = await post("", {
        title: "Feedback",
        language: "English",
        fields: [blank("Your suggestion?", "q1")],
        translations: [hindi],
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      const remove = `/${id}/delete`;
      const restore = `/${id}/restore`;
      for (const action of ["delete", "restore"]) {
        expect((await post(`/invalid/${action}`)).status).toBe(400);
        expect((await post(`/${crypto.randomUUID()}/${action}`)).status).toBe(404);
      }
      expect((await post(remove, {}, "https://other.example")).status).toBe(403);
      uid = "";
      expect((await post(remove)).status).toBe(401);
      uid = other;
      expect((await post(remove)).status).toBe(404);
      uid = owner;
      expect((await post(restore)).status).toBe(404);

      const callId = crypto.randomUUID();
      await db.insert(calls).values({
        id: callId,
        surveyId: id,
        mode: "phone",
        status: "pending",
        surveyLanguage: "Hindi",
      });
      expect((await post(remove)).status).toBe(409);
      await db
        .update(calls)
        .set({ status: "connected", answers: ["अच्छा"], finishedAt: new Date() })
        .where(eq(calls.id, callId));

      const campaignId = crypto.randomUUID();
      const start = new Date(Date.now() + 3600000);
      const end = new Date(start.getTime() + 600000);
      await db.insert(campaigns).values({
        id: campaignId,
        surveyId: id,
        name: "Follow up",
        status: "scheduled",
        start,
        end,
        callbackHash: crypto.randomUUID(),
        recipients: 1,
      });
      expect((await post(remove)).status).toBe(409);
      await db.update(campaigns).set({ status: "cancelled" }).where(eq(campaigns.id, campaignId));

      // A job awaiting reconciliation can outlive its associated call record.
      await db.insert(dispatchJobs).values({
        id: callId,
        ownerId: owner,
        surveyId: id,
        kind: "direct",
        phase: "dial",
        state: "uncertain",
        appId: "sample",
        agentVersion: 1,
        binding: "sample",
        turnTools: false,
        approval: "sample",
        approvedAt: new Date(),
        expiresAt: end,
        start,
        end,
        timezone: "UTC",
        budgetDay: start.toISOString().slice(0, 10),
        recipients: 1,
        dueAt: start,
      });
      expect((await post(remove)).status).toBe(409);
      await db.update(dispatchJobs).set({ state: "finished" }).where(eq(dispatchJobs.id, callId));

      const survey = {
        id,
        language: "English",
        questions: ["Your suggestion?"],
        translations: [hindi],
      };
      const history = { id: callId, surveyId: id, surveyLanguage: "Hindi", answers: ["अच्छा"] };
      expect(await read()).toMatchObject({ surveys: [survey], calls: [history] });
      expect(await (await post(remove)).json()).toEqual({ ok: true });
      expect((await post(remove)).status).toBe(404);
      expect(await read()).toMatchObject({
        surveys: [],
        deletedSurveys: [{ ...survey, deletedAt: expect.any(String) }],
        calls: [history],
      });
      expect(await read(`responses?survey=${id}`)).toMatchObject({ total: 1, items: [history] });
      uid = other;
      expect(JSON.stringify(await read())).not.toContain(id);
      expect((await post(restore)).status).toBe(404);
      uid = owner;

      const tools = workspaceTools(db, owner, { includeAnswers: false });
      const context = { toolCallId: "unit", messages: [], context: {} };
      expect(await tools.listSurveys.execute({}, context)).toMatchObject({ items: [] });
      expect(await tools.readSurvey.execute({ surveyId: id }, context)).toEqual({
        error: "Survey not found.",
      });

      const practice = { id: crypto.randomUUID(), answers: ["Helpful"] };
      const phone = "+12025550123";
      const direct = { id: crypto.randomUUID(), mode: "phone", phone, consent: true };
      const campaign = {
        id: crypto.randomUUID(),
        name: "Follow up",
        phones: [phone],
        consent: true,
        date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        from: "10:00",
        to: "10:30",
        agentBinding: client?.agent.binding,
      };
      for (const [path, body] of Object.entries({
        translations: { translations: [hindi] },
        "test-responses": practice,
        calls: direct,
        campaigns: campaign,
      })) {
        expect((await post(`/${id}/${path}`, body)).status).toBe(404);
      }
      expect(attempts).toBe(0);
      expect(await (await post(restore)).json()).toEqual({ ok: true });
      const restored = (await read()) as { deletedSurveys?: unknown[] };
      expect(restored.deletedSurveys ?? []).toEqual([]);
      expect(restored).toMatchObject({ surveys: [survey], calls: [history] });
      expect((await post(`/${id}/test-responses`, practice)).status).toBe(201);
      // Two tabs submitting the same change must only move the survey once.
      for (const path of [remove, restore]) {
        const results = await Promise.all([post(path), post(path)]);
        expect(results.map((result) => result.status).sort()).toEqual([200, 404]);
      }
      expect(await read()).toMatchObject({ surveys: [survey] });
      const purge = `/${id}/purge`;
      const confirmation = async () => {
        const data = (await read()) as { deletedSurveys: { deletedAt: string }[] };
        return { deletedAt: data.deletedSurveys[0]?.deletedAt };
      };
      expect((await post(purge, { deletedAt: "old" })).status).toBe(404);
      expect((await post(remove)).status).toBe(200);
      const stale = await confirmation();
      expect((await post(purge)).status).toBe(400);
      uid = other;
      expect((await post(purge, stale)).status).toBe(404);
      uid = owner;
      expect((await post(restore)).status).toBe(200);
      expect((await post(remove)).status).toBe(200);
      expect((await post(purge, stale)).status).toBe(404);
      const current = await confirmation();
      await db.update(dispatchJobs).set({ state: "uncertain" }).where(eq(dispatchJobs.id, callId));
      expect((await post(purge, current)).status).toBe(409);
      await db.update(dispatchJobs).set({ state: "finished" }).where(eq(dispatchJobs.id, callId));
      await db.insert(callMedia).values({ callId, details: "test", audio: "test" });
      const results = await Promise.all([post(purge, current), post(purge, current)]);
      expect(results.map((result) => result.status).sort()).toEqual([200, 404]);
      expect((await post(restore)).status).toBe(404);
      expect(await read()).toMatchObject({ surveys: [], calls: [] });
      expect(await db.select().from(calls).where(eq(calls.surveyId, id))).toEqual([]);
      expect(await db.select().from(callMedia).where(eq(callMedia.callId, callId))).toEqual([]);
      expect(await db.select().from(campaigns).where(eq(campaigns.surveyId, id))).toEqual([]);
      expect(await db.select().from(dispatchJobs).where(eq(dispatchJobs.id, callId))).toHaveLength(
        1,
      );
    } finally {
      await db.$client.close();
    }
  },
);
