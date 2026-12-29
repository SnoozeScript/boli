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

import { expect, setSystemTime, test } from "bun:test";
import { eq } from "drizzle-orm";
import { blank } from "../src/builder";
import { missedCall } from "../src/retries";
import type { Auth } from "../src/server/auth";
import { campaignClient } from "../src/server/campaigns";
import { database, migrate } from "../src/server/db";
import { dispatchConfig, phoneHash, queueDueRetry, suppressRun } from "../src/server/dispatch";
import {
  allowedHours,
  DispatchRejected,
  openPhone,
  policy,
  sealPhone,
} from "../src/server/dispatch-policy";
import { claimDispatch, expireDispatch, runDispatch } from "../src/server/dispatch-worker";
import { ingestResult } from "../src/server/results";
import type { Dial } from "../src/server/sarvam";
import {
  calls,
  campaigns,
  dispatchInvitations as invites,
  dispatchJobs as jobs,
  surveysTable,
  syncState,
  turnSessions,
  user,
} from "../src/server/schema";
import { surveys } from "../src/server/surveys";

const origin = "https://example.test";
const env = {
  LIVE_CALLS: "true",
  PUBLIC_URL: origin,
  BOLI_OPERATOR_ID: "local",
  SARVAM_ORG_ID: "org",
  SARVAM_WORKSPACE_ID: "ws",
  SARVAM_APP_ID: "agent",
  SARVAM_APP_VERSION: "3",
  SARVAM_AGENT_PHONE: "+12025550100",
  SARVAM_CONNECTION_ID: "tel",
  SARVAM_API_KEY: "test",
  SARVAM_DISPATCH_KEY: "d".repeat(32),
  SARVAM_TURN_TOOLS: "true",
  SARVAM_TOOL_SECRET: "t".repeat(32),
  SARVAM_CAMPAIGN_WEBHOOK_ID: "hook",
  SARVAM_CAMPAIGN_WEBHOOK_SECRET: "test-only",
};
const number = "+12025550101";
test("only an unanswered or busy call without evidence of participation qualifies", () => {
  for (const status of ["no_answer", "busy"]) {
    expect(missedCall({ status })).toBe(true);
    expect(missedCall({ status, userSpeech: true })).toBe(false);
    expect(missedCall({ status, quality: "review" })).toBe(false);
    for (const participation of ["declined", "withdrawn", "agreed"])
      expect(missedCall({ status, participation })).toBe(false);
  }
  for (const status of ["submitted", "unknown", "connected", "failed", "pending"])
    expect(missedCall({ status })).toBe(false);
});

test("dispatch needs a distinct contact secret, valid agent tools and a verifiable signed route", () => {
  expect(dispatchConfig({})).toBeUndefined();
  for (const key of [
    "SARVAM_DISPATCH_KEY",
    "SARVAM_TOOL_SECRET",
    "SARVAM_CAMPAIGN_WEBHOOK_SECRET",
  ]) {
    expect(() => dispatchConfig({ ...env, [key]: "" })).toThrow();
  }
  const a = dispatchConfig(env);
  const b = dispatchConfig({ ...env, BOLI_OPERATOR_ID: "other" });
  if (!a || !b) throw new Error("Missing test route");
  expect(phoneHash(a, number)).not.toEqual(phoneHash(b, number));
  const token = sealPhone(a.key, "one", number);
  expect(token).not.toContain(number);
  expect(openPhone(a.key, "one", token)).toBe(number);
  expect(() => openPhone(a.key, "other", token)).toThrow();
  const limits = policy({ SARVAM_CALL_FROM: "09:00", SARVAM_CALL_TO: "17:00" });
  const start = new Date("2027-01-01T03:30:00Z");
  const end = new Date("2027-01-01T11:30:00Z");
  expect(allowedHours(limits, start, end)).toBe(true);
  expect(allowedHours(limits, start, new Date(end.getTime() + 1))).toBe(false);
  expect(allowedHours(policy({}), start, new Date("2027-01-01T19:00:00Z"))).toBe(false);
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "transactional dispatch blocks stale approvals, duplicate calls, missed receipts and suppressed imports",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      const ownerId = crypto.randomUUID();
      const config = dispatchConfig({ ...env, BOLI_OPERATOR_ID: ownerId });
      if (!config) throw new Error("Missing dispatch test config");
      const auth = {
        api: { getSession: async () => ({ user: { id: ownerId } }) },
      } as unknown as Auth;
      await db.insert(user).values({ id: ownerId, name: "QA", email: `${ownerId}@example.test` });
      const [survey] = await db
        .insert(surveysTable)
        .values({
          ownerId,
          language: "English",
          title: "Transit",
          questions: ["May we continue?", "How many rides?"],
          translations: [
            {
              title: "यात्रा",
              language: "Hindi",
              fields: [
                { ...blank("क्या हम आगे बढ़ें?", "consent"), kind: "yesno" },
                blank("कितनी यात्राएँ?", "rides"),
              ],
            },
          ],
          fields: [
            { ...blank("May we continue?", "consent"), kind: "yesno" },
            blank("How many rides?", "rides"),
          ],
        })
        .returning();
      if (!survey) throw new Error("Missing test survey");
      const direct = `/workspace/surveys/${survey.id}/calls`;
      const batch = `/workspace/surveys/${survey.id}/campaigns`;
      const provider = crypto.randomUUID();
      const cohort = crypto.randomUUID();
      const requests: Record<string, unknown>[] = [];
      let reads = 0;
      let failRead = true;
      const client = campaignClient(env, async (url, init) => {
        if (init?.method === "GET") {
          reads++;
          if (failRead) return new Response(null, { status: 503 });
          return Response.json(
            String(url).endsWith(cohort)
              ? { cohort_id: cohort, status: "completed", result: { rejected_records: 1 } }
              : { campaign_id: provider, status: "active" },
          );
        }
        requests.push(JSON.parse(String(init?.body)));
        return Response.json(
          String(url).endsWith("/stream")
            ? { cohort_id: cohort, status: "processing" }
            : { campaign_id: provider, status: "scheduled" },
        );
      });
      if (!client) throw new Error("Missing fake provider");
      let dials = 0;
      const dial: Dial = async () => {
        dials++;
        throw new Error("Provider accepted, then the receipt was lost");
      };
      const api = surveys(db, auth, origin, dial, ownerId, undefined, client, config);
      const post = (url: string, body: object) =>
        api.request(url, {
          method: "POST",
          headers: { Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      const lookup = async (id: string) => (await db.select().from(jobs).where(eq(jobs.id, id)))[0];
      const request = {
        agentBinding: config.binding,
        id: crypto.randomUUID(),
        mode: "phone",
        phone: number,
        consent: true,
        participationFieldId: "consent",
      };
      const twoDays = new Date(Date.now() + 172800000).toISOString().slice(0, 10);
      const campaign = {
        language: "Hindi",
        agentBinding: config.binding,
        id: crypto.randomUUID(),
        phones: ["+12025550102", "+12025550103"],
        consent: true,
        name: "Transit",
        from: "10:00",
        to: "11:00",
        date: twoDays,
      };
      const heartbeat = (scope: string, cursor: Date) =>
        db
          .insert(syncState)
          .values({ scope, cursor })
          .onConflictDoUpdate({ target: syncState.scope, set: { cursor, lastError: null } });
      await heartbeat("worker", new Date(0));
      expect((await post(direct, request)).status).toBe(503);
      await heartbeat("worker", new Date());
      config.providerDnd = true;
      await heartbeat("dnd", new Date(0));
      expect((await post(batch, campaign)).status).toBe(503);
      await heartbeat("dnd", new Date());
      expect((await post(direct, { ...request, participationFieldId: "rides" })).status).toBe(400);
      const pair = await Promise.all([post(direct, request), post(direct, request)]);
      expect(pair.map((r) => r.status).sort()).toEqual([200, 202]);
      expect((await post(direct, { ...request, phone: "+12025550104" })).status).toBe(409);
      expect((await post(batch, { ...campaign, phones: [number] })).status).toBe(409);
      expect(dials).toBe(0);
      const [rec] = await db.select().from(invites).where(eq(invites.jobId, request.id));
      expect(rec?.encryptedPhone).toBeTruthy();
      expect(JSON.stringify(rec)).not.toContain(number);
      const worker = (fn: Dial = dial) => runDispatch(db, config, fn, client);
      const leased = await claimDispatch(db);
      expect(leased?.id).toBe(request.id);
      await db
        .update(jobs)
        .set({ leaseUntil: new Date(0) })
        .where(eq(jobs.id, request.id));
      await Promise.all([worker(), worker()]);
      expect(dials).toBe(1);
      expect(await lookup(request.id)).toMatchObject({
        state: "uncertain",
        participationFieldId: "consent",
      });
      expect(await db.select().from(invites).where(eq(invites.jobId, request.id))).toMatchObject([
        { encryptedPhone: null },
      ]);
      expect(await db.select().from(calls).where(eq(calls.id, request.id))).toMatchObject([
        { status: "unknown", runId: rec?.runId, agentVersion: 3 },
      ]);
      expect((await post(direct, { ...request, id: crypto.randomUUID() })).status).toBe(409);
      expect(await worker()).toBe(false);

      config.dayLimit = 1;
      expect((await post(batch, campaign)).status).toBe(429);
      config.dayLimit = 1000;
      expect((await post(batch, campaign)).status).toBe(202);
      expect(
        (await post(batch, { ...campaign, id: crypto.randomUUID(), phones: ["+12025550107"] }))
          .status,
      ).toBe(429);
      expect(requests).toHaveLength(0);
      await worker();
      expect(await lookup(campaign.id)).toMatchObject({ phase: "upload", state: "queued" });
      expect(await db.select().from(campaigns).where(eq(campaigns.id, campaign.id))).toMatchObject([
        { providerId: provider, cohortId: null, signed: true, agentVersion: 3 },
      ]);
      expect(requests[0]).toMatchObject({ app_config: { webhook_config: { webhook_id: "hook" } } });
      expect(JSON.stringify(requests[0])).not.toContain("/api/sarvam/campaign");
      await worker();
      const registered = await db.select().from(invites).where(eq(invites.jobId, campaign.id));
      for (const entry of registered) {
        expect(entry.encryptedPhone).toBeNull();
        expect(requests[1]?.users).toContainEqual(
          expect.objectContaining({
            user_identifier: entry.runId,
            app_variables: expect.objectContaining({
              boli_run_id: entry.runId,
              survey_title: "यात्रा",
            }),
            app_overrides: expect.objectContaining({
              initial_language_name: "Hindi",
              initial_bot_message: expect.stringContaining("किस भाषा"),
            }),
          }),
        );
        expect(
          await db.select().from(turnSessions).where(eq(turnSessions.runId, entry.runId)),
        ).toHaveLength(1);
      }
      expect(await lookup(campaign.id)).toMatchObject({
        phase: "poll",
        importStatus: "processing",
      });
      await db
        .update(jobs)
        .set({ dueAt: new Date(0) })
        .where(eq(jobs.id, campaign.id));
      await worker();
      expect(reads).toBe(2);
      expect(await lookup(campaign.id)).toMatchObject({
        phase: "poll",
        state: "queued",
        reason: expect.stringContaining("unavailable"),
      });
      failRead = false;
      expect((await post(batch, { check: campaign.id })).status).toBe(200);
      await worker();
      expect(reads).toBe(4);
      expect(await lookup(campaign.id)).toMatchObject({
        importStatus: "completed",
        rejectedRecords: 1,
        reason: expect.stringContaining("incomplete"),
      });
      expect(await (await api.request(`${batch}?details=true`)).json()).toMatchObject({
        agent: { turnTools: true, version: 3 },
        campaigns: [{ phase: "poll", completed: 0, partial: 0, rejectedRecords: 1 }],
      });
      expect(requests).toHaveLength(2);

      const blocked = {
        ...campaign,
        id: crypto.randomUUID(),
        from: "14:00",
        to: "15:00",
        phones: ["+12025550105"],
      };
      expect((await post(batch, blocked)).status).toBe(202);
      expect(
        (await post("/workspace/dispatch/suppress", { phone: blocked.phones[0] })).status,
      ).toBe(200);
      await worker();
      expect(await lookup(blocked.id)).toMatchObject({ state: "blocked" });
      expect(requests).toHaveLength(2);
      expect(
        (await post(direct, { ...request, id: crypto.randomUUID(), phone: blocked.phones[0] }))
          .status,
      ).toBe(409);
      if (rec) await db.transaction((tx) => suppressRun(tx, rec.runId));
      expect(await (await api.request("/workspace/dispatch")).json()).toMatchObject({
        suppressed: 2,
        paused: false,
      });

      const resetRate = () =>
        db
          .update(jobs)
          .set({ sentAt: new Date(0) })
          .where(eq(jobs.ownerId, ownerId));
      await resetRate();
      const crash = { ...request, id: crypto.randomUUID(), phone: "+12025550108" };
      expect((await post(direct, crash)).status).toBe(202);
      await db
        .update(jobs)
        .set({ state: "sending", leaseUntil: new Date(0) })
        .where(eq(jobs.id, crash.id));
      await worker();
      expect(await lookup(crash.id)).toMatchObject({ state: "uncertain" });
      expect(dials).toBe(1);
      const reject = { ...request, id: crypto.randomUUID(), phone: "+12025550109" };
      expect((await post(direct, reject)).status).toBe(202);
      await worker(async () => {
        throw new DispatchRejected();
      });
      expect(await lookup(reject.id)).toMatchObject({ state: "rejected" });

      const expired = { ...reject, id: crypto.randomUUID() };
      expect((await post(direct, expired)).status).toBe(202);
      await db
        .update(jobs)
        .set({ expiresAt: new Date(0) })
        .where(eq(jobs.id, expired.id));
      await expireDispatch(db);
      expect(await lookup(expired.id)).toMatchObject({ state: "blocked" });
      expect(await db.select().from(invites).where(eq(invites.jobId, expired.id))).toMatchObject([
        { encryptedPhone: null },
      ]);

      // Provider result can arrive before the dial endpoint responds.
      const early = { ...reject, id: crypto.randomUUID() };
      expect((await post(direct, early)).status).toBe(202);
      const attempt_id = crypto.randomUUID();
      let callbackStatus = 0;
      let run: string | undefined;
      await worker(async (_survey, _phone, token, runId) => {
        run = runId;
        const result = await post("/sarvam/result", {
          attempt_id,
          status: "no_answer",
          app_id: config.appId,
          app_version: config.agentVersion,
          webhook_config: { metadata: { token } },
        });
        callbackStatus = result.status;
        return attempt_id;
      });
      expect(callbackStatus).toBe(200);
      expect(run).toBeTruthy();
      expect(await lookup(early.id)).toMatchObject({
        state: "finished",
        providerAttemptId: attempt_id,
      });
      expect(await db.select().from(calls).where(eq(calls.id, early.id))).toMatchObject([
        { status: "no_answer", runId: run },
      ]);
      expect((await post(direct, { ...early, id: crypto.randomUUID() })).status).toBe(429);
      await resetRate();
      const changed = { ...reject, id: crypto.randomUUID() };
      expect((await post(direct, changed)).status).toBe(202);
      await db
        .update(surveysTable)
        .set({ title: "Changed after consent" })
        .where(eq(surveysTable.id, survey.id));
      await worker();
      expect(await lookup(changed.id)).toMatchObject({ state: "blocked" });
      expect(dials).toBe(1);

      const uncertain = { ...blocked, id: crypto.randomUUID(), phones: ["+12025550110"] };
      expect((await post(batch, uncertain)).status).toBe(202);
      let submissions = 0;
      const noReceipt = campaignClient(env, async (url) => {
        submissions++;
        if (String(url).endsWith("/stream")) throw new Error("Lost acceptance receipt");
        return Response.json({ campaign_id: crypto.randomUUID(), status: "scheduled" });
      });
      if (!noReceipt) throw new Error("Missing fake provider");
      await runDispatch(db, config, dial, noReceipt);
      await runDispatch(db, config, dial, noReceipt);
      expect(await lookup(uncertain.id)).toMatchObject({ phase: "upload", state: "uncertain" });
      expect((await post(batch, uncertain)).status).toBe(200);
      expect((await post(batch, { ...uncertain, id: crypto.randomUUID() })).status).toBe(409);
      expect(await runDispatch(db, config, dial, noReceipt)).toBe(false);
      expect(submissions).toBe(2);
    } finally {
      await db.$client.close();
    }
  },
  20000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "limited retries, history and manual redial for verified misses",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      const ownerId = crypto.randomUUID();
      const config = dispatchConfig({ ...env, BOLI_OPERATOR_ID: ownerId });
      if (!config) throw new Error("Missing dispatch test config");
      const auth = {
        api: { getSession: async () => ({ user: { id: ownerId } }) },
      } as unknown as Auth;
      await db.insert(user).values({ id: ownerId, name: "QA", email: `${ownerId}@example.test` });

      const [survey] = await db
        .insert(surveysTable)
        .values({ ownerId, language: "English", title: "Feedback", questions: ["How was it?"] })
        .returning();
      if (!survey) throw Error();
      const direct = `/workspace/surveys/${survey.id}/calls`;
      const provider = crypto.randomUUID(),
        cohort = crypto.randomUUID();
      const client = campaignClient(env, async (url) =>
        Response.json(
          String(url).endsWith("/stream")
            ? { cohort_id: cohort, status: "processing" }
            : { campaign_id: provider, status: "scheduled" },
        ),
      );
      if (!client) throw Error();
      const api = surveys(
        db,
        auth,
        origin,
        async () => {
          throw Error();
        },
        ownerId,
        undefined,
        client,
        config,
      );
      const post = (url: string, body: object) =>
        api.request(url, {
          method: "POST",
          headers: { Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      const now = new Date();
      await db
        .insert(syncState)
        .values({ scope: "worker", cursor: now })
        .onConflictDoUpdate({ target: syncState.scope, set: { cursor: now } });
      const input = {
        id: crypto.randomUUID(),
        agentBinding: config.binding,
        phone: number,
        consent: true,
        mode: "phone",
        maxRetries: 2,
        retryMinutes: 30,
      };
      const reset = () =>
        db
          .update(jobs)
          .set({ sentAt: new Date(0) })
          .where(eq(jobs.ownerId, ownerId));
      const history = async (id: string) => (await api.request(`/workspace/calls/${id}`)).json();
      const sent: string[] = [];
      const worker = (status: string) =>
        runDispatch(
          db,
          config,
          async (_survey, phone, token) => {
            sent.push(phone);
            const attempt_id = crypto.randomUUID();
            await post("/sarvam/result", {
              attempt_id,
              status,
              app_id: config.appId,
              app_version: config.agentVersion,
              webhook_config: { metadata: { token } },
            });
            return attempt_id;
          },
          client,
        );
      expect((await post(direct, { ...input, maxRetries: 4 })).status).toBe(400);
      expect((await post(direct, input)).status).toBe(202);
      let id: string = input.id;
      for (const [i, status] of ["no_answer", "busy", "no_answer"].entries()) {
        await worker(status);
        expect(sent).toHaveLength(i + 1);
        const [invite] = await db.select().from(invites).where(eq(invites.jobId, id));
        expect(await history(id)).toMatchObject({
          canRetry: true,
          status,
          attempts: expect.arrayContaining([{ id, at: expect.any(String), status }]),
        });
        if (i === 2) {
          expect(invite?.encryptedPhone).toBeNull();
          expect(invite?.retryAt).toBeNull();
          break;
        }
        expect(invite?.retryAt?.getTime()).toBeGreaterThan(Date.now() + 29 * 60000);
        await queueDueRetry(db, config);
        expect(await db.select().from(jobs).where(eq(jobs.retryOf, id))).toHaveLength(0);
        await reset();
        await db
          .update(calls)
          .set({ finishedAt: new Date(Date.now() - 1900000) })
          .where(eq(calls.id, id));
        await db
          .update(invites)
          .set({ retryAt: new Date(0) })
          .where(eq(invites.jobId, id));
        await Promise.all([queueDueRetry(db, config), queueDueRetry(db, config)]);
        const children = await db.select().from(jobs).where(eq(jobs.retryOf, id));
        expect(children).toHaveLength(1);
        expect(children[0]?.maxRetries).toBe(1 - i);
        expect(await history(id)).toMatchObject({ canRetry: false, retryAt: null });
        if (!children[0]) throw Error();
        id = children[0].id;
      }
      const first = await history(input.id);
      expect(first.attempts).toHaveLength(3);
      expect(JSON.stringify(first)).not.toContain(number);
      expect(first).not.toHaveProperty("series");
      const list = await (await api.request("/workspace/data")).json();
      expect(list.calls[0].attempts).toEqual(first.attempts);
      await reset();
      const manual = { ...input, id: crypto.randomUUID(), retryOf: id };
      expect((await post(direct, { ...manual, consent: false })).status).toBe(400);
      expect((await post(direct, { ...manual, phone: "+12025550109" })).status).toBe(409);
      expect((await post(direct, manual)).status).toBe(202);
      expect((await post(direct, { ...manual, id: crypto.randomUUID() })).status).toBe(409);
      await worker("connected");
      expect(await history(manual.id)).toMatchObject({ canRetry: false, retryAt: null });
      expect((await history(manual.id)).attempts).toHaveLength(4);
      const batch = {
        id: crypto.randomUUID(),
        name: "Feedback",
        phones: ["+12025550102", "+12025550103", "+12025550104"],
        agentBinding: config.binding,
        consent: true,
        maxRetries: 1,
        retryMinutes: 15,
        date: new Date(Date.now() + 172800000).toISOString().slice(0, 10),
        from: "10:00",
        to: "11:00",
      };
      expect((await post(`/workspace/surveys/${survey.id}/campaigns`, batch)).status).toBe(202);
      await worker("busy");
      await worker("busy");
      const entries = await db.select().from(invites).where(eq(invites.jobId, batch.id));
      for (const [i, entry] of entries.entries()) {
        await ingestResult(
          db,
          {
            attempt: crypto.randomUUID(),
            campaign: provider,
            cohort,
            invitation: entry.runId,
            status: i === 1 ? "connected" : "busy",
            app: config.appId,
            version: config.agentVersion,
          },
          { kind: "analytics", ownerId },
        );
        const [updated] = await db.select().from(invites).where(eq(invites.runId, entry.runId));
        expect(!!updated?.retryAt).toBe(i !== 1);
        expect(!!updated?.encryptedPhone).toBe(i !== 1);
        if (!i) {
          await db.transaction((tx) => suppressRun(tx, entry.runId));
          expect(
            await db.select().from(invites).where(eq(invites.runId, entry.runId)),
          ).toMatchObject([{ encryptedPhone: null, retryAt: null }]);
        }
      }
      expect(entries).toHaveLength(3);
      const later = new Date(`${batch.date}T11:30:00+05:30`);
      setSystemTime(later);
      await db.update(syncState).set({ cursor: later }).where(eq(syncState.scope, "worker"));
      await db
        .update(jobs)
        .set({ dueAt: new Date(later.getTime() + 60000) })
        .where(eq(jobs.id, batch.id));
      await worker("connected");
      expect(sent).toHaveLength(5);
      expect(
        (await (await api.request(`/workspace/surveys/${survey.id}/campaigns?details=true`)).json())
          .campaigns[0],
      ).toMatchObject({ attempts: 4, connected: 2 });
      expect(
        (await (await api.request(`/workspace/responses?allCalls=1&campaign=${batch.id}`)).json())
          .total,
      ).toBe(4);
    } finally {
      setSystemTime();
      await db.$client.close();
    }
  },
  20000,
);
