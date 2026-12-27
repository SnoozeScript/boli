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
import { createHash, createHmac, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { blank, toDraft } from "../src/builder";
import type { Auth } from "../src/server/auth";
import { type Database, database, migrate } from "../src/server/db";
import { ingestResult, resultRoutes, signedBody } from "../src/server/results";
import {
  calls,
  campaigns,
  dispatchInvitations,
  dispatchJobs,
  dispatchSuppressions,
  resultsInbox,
  surveysTable,
  user,
} from "../src/server/schema";
import { surveys } from "../src/server/surveys";
import { createTurnSession } from "../src/server/turns";
import type { TurnDecision } from "../src/server/turns-engine";

const key = "local-synthetic-webhook-test-only";
const token = () => randomBytes(32).toString("hex");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
function signature(body: string, stamp = String(Math.floor(Date.now() / 1000))) {
  return {
    "Sarvam-Timestamp": stamp,
    "Sarvam-Signature": `sha256=${createHmac("sha256", key).update(`${stamp}.${body}`).digest("hex")}`,
  };
}

test("webhook verification uses exact request bytes, the configured secret and a short replay window", () => {
  const now = 1700000000000;
  const body = '{ "answer": "हाँ" }';
  const stamp = String(now / 1000);
  const sig = signature(body, stamp)["Sarvam-Signature"];
  const bytes = Buffer.from(body);
  expect(signedBody(bytes, key, stamp, sig, now)).toBe(true);
  expect(signedBody(Buffer.from(JSON.stringify(JSON.parse(body))), key, stamp, sig, now)).toBe(
    false,
  );
  for (const invalid of [undefined, "", "sha256=invalid", sig.slice(7)])
    expect(signedBody(bytes, key, stamp, invalid, now)).toBe(false);
  expect(signedBody(bytes, undefined, stamp, sig, now)).toBe(false);
  expect(signedBody(bytes, "different", stamp, sig, now)).toBe(false);
  for (const skew of [-301000, 301000])
    expect(signedBody(bytes, key, stamp, sig, now + skew)).toBe(false);
});

test("invalid callback bodies and missing or invalid campaign verification fail before database access", async () => {
  const api = resultRoutes({} as Database, { SARVAM_CAMPAIGN_WEBHOOK_SECRET: key });
  const send = (path: string, body: string, headers?: Record<string, string>) =>
    api.request(path, { method: "POST", body, headers });
  for (const body of ["{}", "bad JSON", '{"attempt_id":"forged","status":"connected"}'])
    expect((await send("/sarvam/result", body)).status).toBe(400);
  const event = JSON.stringify({
    campaign_id: "campaign",
    cohort_id: "cohort",
    attempt_id: "attempt",
    completion_status: "completed",
    connectivity_status: "connected",
  });
  expect((await send("/sarvam/campaign", event)).status).toBe(403);
  expect((await send("/sarvam/campaign", event, signature(`${event} `))).status).toBe(403);
  expect((await send("/sarvam/campaign", "{}", signature("{}"))).status).toBe(400);
});

async function fixture(db: Database) {
  const ownerId = crypto.randomUUID();
  await db
    .insert(user)
    .values({ id: ownerId, name: "Results test", email: `${ownerId}@example.com` });
  const survey = {
    id: crypto.randomUUID(),
    ownerId,
    ...toDraft({
      title: "Transit test",
      language: "English",
      fields: [
        { ...blank("Took a bus?", "bus"), kind: "yesno", required: true },
        { ...blank("Wait time?", "minutes"), kind: "integer", min: 0 },
      ],
    }),
  };
  await db.insert(surveysTable).values(survey);
  const first = new Date();
  const end = new Date(Date.now() + 3600000);
  const job = {
    ownerId,
    surveyId: survey.id,
    appId: "app",
    agentVersion: 5,
    binding: "test-binding",
    turnTools: true,
    approval: "local",
    approvedAt: first,
    expiresAt: end,
    start: first,
    end,
    timezone: "UTC" as const,
    budgetDay: "2000-01-01",
    recipients: 1,
    dueAt: end,
  };
  const direct = async (dispatched = false) => {
    const attempt = crypto.randomUUID(),
      id = crypto.randomUUID(),
      runId = crypto.randomUUID();
    const receipt = token();
    await db.insert(calls).values({
      id,
      mode: "phone",
      status: "submitted",
      surveyId: survey.id,
      attemptId: attempt,
      callbackHash: hash(receipt),
      runId: dispatched ? runId : null,
    });
    if (dispatched) {
      await db.insert(dispatchJobs).values({
        ...job,
        id,
        kind: "direct",
        phase: "dial",
        state: "submitted",
        providerAttemptId: attempt,
      });
      await db.insert(dispatchInvitations).values({ runId, jobId: id, phoneHash: hash(id) });
      await createTurnSession(db, { runId, mode: "phone", survey });
    }
    const row = async () => (await db.select().from(calls).where(eq(calls.id, id)))[0];
    const payload = {
      attempt_id: attempt,
      status: "connected",
      app_id: job.appId,
      app_version: job.agentVersion,
      webhook_config: { metadata: { token: receipt } },
    };
    return { id, runId, attempt, receipt, row, payload };
  };
  return { survey, job, direct };
}

function integration(
  name: string,
  fn: (db: Database, data: Awaited<ReturnType<typeof fixture>>) => Promise<void>,
) {
  test.skipIf(!process.env.TEST_DATABASE_URL)(name, async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      await fn(db, await fixture(db));
    } finally {
      await db.$client.close();
    }
  });
}

integration(
  "legacy results enrich one attempt once and quarantine competing finals",
  async (db, { direct }) => {
    const { attempt, receipt, row, payload } = await direct();
    const api = resultRoutes(db, {});
    const send = (patch: object) =>
      api.request("/sarvam/result", {
        method: "POST",
        body: JSON.stringify({ ...payload, ...patch }),
      });
    expect((await send({ attempt_id: "different" })).status).toBe(403);
    expect((await send({ webhook_config: { metadata: { token: token() } } })).status).toBe(403);
    expect((await row())?.status).toBe("submitted");
    const source = { kind: "inline" as const, token: receipt };
    const event = { attempt, status: "connected" as const, variables: { answer_1: "Yes" } };
    expect(await ingestResult(db, event, source)).toBe("applied");
    expect(await row()).toMatchObject({ quality: "partial", answers: ["Yes", null] });
    const final = { ...event, variables: { survey_answers: '{"answer_1":"Yes","answer_2":"0"}' } };
    const outcomes = await Promise.all([
      ingestResult(db, final, source),
      ingestResult(db, final, source),
    ]);
    expect(outcomes.sort()).toEqual(["applied", "duplicate"]);
    expect(await row()).toMatchObject({
      status: "connected",
      quality: "complete",
      answers: ["Yes", "0"],
    });
    expect(await ingestResult(db, { ...event, status: "no_answer" }, source)).toBe("stale");
    expect(await ingestResult(db, { ...event, completion: "partial" }, source)).toBe("stale");
    expect(await row()).toMatchObject({ quality: "complete", answers: ["Yes", "0"] });
    await ingestResult(db, { ...event, variables: { answer_1: "Yes", answer_2: "9" } }, source);
    expect(await row()).toMatchObject({ quality: "review", answers: [null, null] });
    await ingestResult(db, { ...final, duration: 30 }, source);
    expect(await row()).toMatchObject({ quality: "review", answers: [null, null] });
    const inbox = await db.select().from(resultsInbox).where(eq(resultsInbox.attemptId, attempt));
    expect(inbox.some((r) => r.disposition === "conflict")).toBe(true);
    expect(JSON.stringify(inbox)).not.toContain(receipt);
    expect(JSON.stringify(inbox)).not.toContain("survey_answers");
  },
);

integration(
  "a connection is independent of speech evidence, extracted data and completion",
  async (db, { direct }) => {
    const api = resultRoutes(db, {});
    for (const [survey_answers, quality] of [
      ["{}", "empty"],
      ['{"answer_1":"Yes","answer_2":"0"}', "review"],
    ] as const) {
      const { payload, row } = await direct();
      const response = await api.request("/sarvam/result", {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          interaction_transcript: [{ role: "bot", en_text: "Hello" }],
          output_agent_variables: { survey_answers },
        }),
      });
      expect(response.status).toBe(200);
      expect(await row()).toMatchObject({
        status: "connected",
        userSpeech: false,
        quality,
        answers: [null, null],
      });
    }
  },
);

integration(
  "a registered direct invitation accepts authenticated turns and removes published answers on late opt-out",
  async (db, { survey, direct }) => {
    const { id, runId, payload, row } = await direct(true);
    const secret = token();
    // Only configure the in-process route while constructing this test app.
    const previous = process.env.SARVAM_TOOL_SECRET;
    const api = (() => {
      try {
        process.env.SARVAM_TOOL_SECRET = secret;
        return surveys(db, {} as Auth, "http://localhost");
      } finally {
        if (previous === undefined) delete process.env.SARVAM_TOOL_SECRET;
        else process.env.SARVAM_TOOL_SECRET = previous;
      }
    })();
    const interaction = crypto.randomUUID();
    const post = async (action: string, revision: number, slot: string, value: string) => {
      const res = await api.request("/sarvam/turn", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}` },
        body: JSON.stringify({
          boli_run_id: runId,
          interaction_id: interaction,
          action,
          revision,
          slot,
          value,
        }),
      });
      expect(res.status).toBe(200);
      return (await res.json()) as TurnDecision;
    };
    expect((await post("language", 0, "language", "Tamil")).slot).toBe("permission");
    expect((await post("answer", 1, "permission", "ஆம்")).slot).toBe("answer_1");
    expect((await post("answer", 2, "answer_1", "ஆம்")).slot).toBe("answer_2");
    expect((await post("answer", 3, "answer_2", "௦")).done).toBe(true);
    const report = (patch: object = {}) =>
      api.request("/sarvam/result", {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          interaction_id: interaction,
          output_agent_variables: { survey_answers: '{"answer_1":"Yes","answer_2":"0"}' },
          ...patch,
        }),
      });
    expect((await report({ app_version: 7 })).status).toBe(403);
    expect((await report()).status).toBe(200);
    expect(await row()).toMatchObject({
      quality: "complete",
      participation: "agreed",
      spokenLanguage: "Tamil",
      answers: ["Yes", "0"],
    });
    expect((await post("opt_out", 4, "", "")).outcome).toBe("withdrawn");
    expect(await row()).toMatchObject({
      quality: "withdrawn",
      participation: "withdrawn",
      answers: null,
    });
    expect((await report({ duration: 10 })).status).toBe(200);
    expect(await row()).toMatchObject({ quality: "withdrawn", answers: null });
    const stops = await db
      .select()
      .from(dispatchSuppressions)
      .where(eq(dispatchSuppressions.ownerId, survey.ownerId));
    expect(stops.map((r) => r.phoneHash)).toEqual([hash(id)]);
  },
);

integration(
  "signed campaigns reject token fallback and safely recover an early result after the cohort receipt",
  async (db, { survey, job }) => {
    const api = resultRoutes(db, { SARVAM_CAMPAIGN_WEBHOOK_SECRET: key });
    const campaignId = crypto.randomUUID(),
      providerId = crypto.randomUUID(),
      cohortId = crypto.randomUUID();
    const runId = crypto.randomUUID(),
      attempt = crypto.randomUUID(),
      receipt = token();
    await db.insert(campaigns).values({
      id: campaignId,
      providerId,
      signed: true,
      agentVersion: job.agentVersion,
      surveyId: survey.id,
      name: "Test",
      callbackHash: hash(receipt),
      status: "unknown",
      recipients: 1,
      start: job.start,
      end: job.end,
    });
    await db.insert(dispatchJobs).values({
      ...job,
      id: campaignId,
      kind: "campaign",
      phase: "upload",
      state: "uncertain",
      turnTools: false,
    });
    await db
      .insert(dispatchInvitations)
      .values({ runId, jobId: campaignId, phoneHash: hash(runId) });
    const payload = {
      campaign_id: providerId,
      cohort_id: cohortId,
      attempt_id: attempt,
      user_identifier: runId,
      app_id: job.appId,
      app_version: job.agentVersion,
      metadata: { token: receipt },
      completion_status: "completed",
      connectivity_status: "connected",
      output_agent_variables: { survey_answers: '{"answer_1":"Yes","answer_2":"0"}' },
    };
    const send = (patch: object = {}, signed = true) => {
      const body = JSON.stringify({ ...payload, ...patch });
      return api.request("/sarvam/campaign", {
        method: "POST",
        body,
        headers: signed ? signature(body) : {},
      });
    };
    expect((await send({}, false)).status).toBe(403);
    expect((await send({ user_identifier: crypto.randomUUID() })).status).toBe(403);
    expect((await send({ app_id: "wrong" })).status).toBe(403);
    expect((await send()).status).toBe(503);
    const rows = () => db.select().from(calls).where(eq(calls.campaignId, campaignId));
    expect(await rows()).toHaveLength(0);
    expect(
      await db.select().from(resultsInbox).where(eq(resultsInbox.attemptId, attempt)),
    ).toMatchObject([{ disposition: "awaiting_cohort" }]);
    await db.update(campaigns).set({ cohortId }).where(eq(campaigns.id, campaignId));
    await db
      .update(dispatchJobs)
      .set({ phase: "poll", state: "finished" })
      .where(eq(dispatchJobs.id, campaignId));
    expect((await send({ cohort_id: "other" })).status).toBe(403);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    expect((await send({}, false)).status).toBe(403);
    expect(await rows()).toMatchObject([
      { quality: "complete", completion: "completed", answers: ["Yes", "0"], runId },
    ]);
    expect(await rows()).toHaveLength(1);
  },
);
