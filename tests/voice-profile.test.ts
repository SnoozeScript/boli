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
import type { Auth } from "../src/server/auth";
import { campaignClient } from "../src/server/campaigns";
import { database, migrate } from "../src/server/db";
import { dispatchConfig, syncScope } from "../src/server/dispatch";
import { runDispatch } from "../src/server/dispatch-worker";
import { dispatchJobs, surveysTable, syncState, user, voiceProfiles } from "../src/server/schema";
import { surveys } from "../src/server/surveys";
import { voiceProfilesFor } from "../src/server/voice-profile";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "personal agents use private keys, separate call budgets and owner-specific workers",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const origin = "https://boli.example";
    const operator = crypto.randomUUID(),
      alice = crypto.randomUUID(),
      bob = crypto.randomUUID();
    const env = {
      PUBLIC_URL: origin,
      SARVAM_DISPATCH_KEY: "x".repeat(40),
      SARVAM_TURN_TOOLS: "true",
      SARVAM_TOOL_SECRET: "do-not-inherit",
      SARVAM_API_KEY: "server-only",
      LIVE_CALLS: "true",
    };
    const checks: string[] = [];
    const send = (async (url, init) => {
      if (init?.method && init.method !== "GET") throw Error("Unexpected provider write");
      const key = new Headers(init?.headers).get("X-API-Key");
      checks.push(String(url));
      if (key === "bad") return new Response("invalid", { status: 403 });
      return Response.json({ reference_id: "ref", url: "wss://apps.sarvam.ai/private" });
    }) as typeof fetch;
    try {
      await migrate(db);
      const service = voiceProfilesFor(db, env, operator, send);
      const forUser = (uid: string, profiles = service, base = origin) => {
        const auth = {
          api: { getSession: async () => ({ user: { id: uid } }) },
        } as unknown as Auth;
        const api = surveys(
          db,
          auth,
          base,
          undefined,
          operator,
          undefined,
          undefined,
          undefined,
          profiles,
        );
        return (path: string, body?: object) =>
          api.request(`/workspace/${path}`, {
            method: body ? "POST" : "GET",
            headers: { Origin: base, "Content-Type": "application/json" },
            body: body && JSON.stringify(body),
          });
      };
      const a = forUser(alice),
        b = forUser(bob);
      const profile = {
        org: "org",
        workspace: "workspace",
        agent: "agent-a",
        version: 3,
        key: "alice-credential",
        connection: "line",
        caller: "+12025550111",
        dailyLimit: 1,
        live: true,
      };
      await db
        .insert(user)
        .values([alice, bob].map((id) => ({ id, name: "QA", email: `${id}@example.test` })));
      const [formA, formB] = await db
        .insert(surveysTable)
        .values(
          [alice, bob].map((ownerId) => ({
            ownerId,
            title: "Water",
            language: "English" as const,
            questions: ["Is the pump working?"],
          })),
        )
        .returning();
      if (!formA || !formB) throw Error();
      expect((await forUser(operator)("voice", { profile })).status).toBe(403);
      expect(await (await forUser(operator)("data")).json()).toMatchObject({
        live: false,
        callPause: "managed",
      });
      expect((await a("voice", { profile: { ...profile, agent: "/invalid" } })).status).toBe(400);
      expect(await (await a("data")).json()).toMatchObject({ live: false });
      expect(await (await a("data")).json()).not.toHaveProperty("callPause");
      const previewId = crypto.randomUUID();
      const preview = forUser(previewId);
      await db.insert(user).values({
        id: previewId,
        name: "Preview",
        email: `${previewId}@example.test`,
      });
      const inactive = { ...profile, live: false };
      expect((await preview("voice", { profile: inactive })).status).toBe(200);
      const paused = await (await preview("data")).json();
      expect(paused).toMatchObject({ live: false, callPause: "account" });
      expect(paused).not.toHaveProperty("liveAgent");
      expect(JSON.stringify(paused)).not.toContain(profile.key);
      expect(JSON.stringify(paused)).not.toContain(profile.caller);
      env.LIVE_CALLS = "false";
      expect(await (await preview("data")).json()).toMatchObject({
        live: false,
        callPause: "deployment",
      });
      env.LIVE_CALLS = "true";
      expect((await a("voice", { profile })).status).toBe(200);
      expect(await (await b("voice")).text()).not.toContain("agent-a");
      expect(
        (
          await b("voice", {
            profile: {
              ...profile,
              key: "bob-credential",
              agent: "agent-b",
              caller: "+12025550112",
            },
          })
        ).status,
      ).toBe(200);
      expect(checks.length).toBe(3);
      expect(checks[0]).toContain("/apps/agent-a/url?interaction_type=call&version=3");
      const rejected = forUser(crypto.randomUUID());
      const denied = await rejected("voice", { profile: { ...inactive, key: "bad" } });
      expect(denied.status).toBe(400);
      expect(await denied.text()).toContain("could not verify this agent");
      expect(await (await rejected("voice")).json()).not.toHaveProperty("profile");
      expect(checks).toHaveLength(4);

      const dev = {
        PUBLIC_URL: "http://127.0.0.1:5173",
        HOST: "127.0.0.1",
        NODE_ENV: "development",
        LIVE_CALLS: "false",
        SARVAM_DISPATCH_KEY: "local".repeat(8),
      };
      const devId = crypto.randomUUID();
      await db.insert(user).values({ id: devId, name: "Dev", email: `${devId}@example.test` });
      for (const override of [
        { HOST: "0.0.0.0" },
        { NODE_ENV: "production" },
        { LIVE_CALLS: "true" },
        { PUBLIC_URL: "http://boli.example" },
        { SARVAM_DISPATCH_KEY: "" },
      ]) {
        const config = { ...dev, ...override };
        const blocked = forUser(
          devId,
          voiceProfilesFor(db, config, operator, send),
          config.PUBLIC_URL,
        );
        expect(await (await blocked("voice")).json()).toEqual({ available: false });
        expect((await blocked("voice", { profile: inactive })).status).toBe(403);
      }
      const local = forUser(devId, voiceProfilesFor(db, dev, operator, send), dev.PUBLIC_URL);
      expect((await local("voice", { profile })).status).toBe(403);
      expect(checks).toHaveLength(4);
      expect((await local("voice", { profile: inactive })).status).toBe(200);
      expect(checks).toHaveLength(5);
      const saved = await (await local("voice")).json();
      expect(saved).toMatchObject({
        local: true,
        canDial: false,
        profile: { version: 3, live: false },
      });
      expect(JSON.stringify(saved)).not.toContain(profile.key);
      const settings = (await (await a("voice")).json()) as { revision: string };
      expect(JSON.stringify(settings)).not.toContain(profile.key);
      const [row] = await db.select().from(voiceProfiles).where(eq(voiceProfiles.userId, alice));
      expect(row?.encryptedConfig).toBeTruthy();
      expect(row?.encryptedConfig).not.toContain(profile.key);
      const envA = await service.environment(alice),
        envB = await service.environment(bob);
      if (!envA || !envB) throw Error();
      expect(envA.SARVAM_API_KEY).toBe(profile.key);
      expect(envB.SARVAM_API_KEY).toBe("bob-credential");
      expect(envB.SARVAM_TOOL_SECRET).toBeUndefined();
      const configA = dispatchConfig(envA),
        configB = dispatchConfig(envB);
      if (!configA || !configB) throw Error();
      expect(await (await a("data")).json()).toMatchObject({
        live: true,
        liveAgent: { binding: configA.binding, phone: profile.caller },
      });
      expect(await (await b("rehearsal")).json()).toEqual({ version: 3, turnTools: false });
      expect((await b(`surveys/${formA.id}/campaigns?details=true`)).status).toBe(404);
      expect((await b("voice", { revision: settings.revision, profile: null })).status).toBe(409);
      const req = {
        phone: "+12025550101",
        mode: "phone",
        id: crypto.randomUUID(),
        agentBinding: configA.binding,
        consent: true,
      };
      const path = `surveys/${formA.id}/calls`;
      expect((await b(path, req)).status).toBe(404);
      expect((await a(path, { ...req, agentBinding: configB.binding })).status).toBe(409);
      const heartbeat = async (scope: string) => {
        const cursor = new Date();
        await db
          .insert(syncState)
          .values({ scope, cursor })
          .onConflictDoUpdate({ target: syncState.scope, set: { cursor, lastError: null } });
      };
      await heartbeat("worker");
      await heartbeat(syncScope("dnd", configB));
      expect((await a(path, req)).status).toBe(503);
      await heartbeat(syncScope("dnd", configA));
      expect((await a(path, req)).status).toBe(202);
      expect((await a("voice", { revision: settings.revision, profile: null })).status).toBe(409);
      expect(
        (await a("voice/calling", { revision: settings.revision, live: false, dailyLimit: 1 }))
          .status,
      ).toBe(409);
      const batchB = campaignClient(envB, send),
        batchA = campaignClient(envA, send);
      if (!batchA || !batchB) throw Error();
      const sent: string[] = [];
      const dial = async () => {
        sent.push("a");
        return crypto.randomUUID();
      };
      expect(await runDispatch(db, configB, dial, batchB)).toBe(false);
      expect(await runDispatch(db, configA, dial, batchA)).toBe(true);
      expect(sent).toEqual(["a"]);
      expect((await b(`calls/${req.id}`)).status).toBe(404);
      expect(
        (
          await b(`surveys/${formB.id}/calls`, {
            ...req,
            id: crypto.randomUUID(),
            agentBinding: configB.binding,
          })
        ).status,
      ).toBe(202);
      expect(
        (await db.select().from(dispatchJobs).where(eq(dispatchJobs.id, req.id)))[0]?.ownerId,
      ).toBe(alice);
      await db.update(dispatchJobs).set({ state: "finished" }).where(eq(dispatchJobs.ownerId, bob));
      await db
        .update(dispatchJobs)
        .set({ state: "finished" })
        .where(eq(dispatchJobs.ownerId, alice));
      expect((await a("voice", { revision: settings.revision, profile: null })).status).toBe(200);
      expect(await (await a("data")).json()).toMatchObject({ live: false });
      expect(await (await a("data")).json()).not.toHaveProperty("callPause");
      expect(await (await b("data")).json()).toMatchObject({ live: true });
    } finally {
      await db.$client.close();
    }
  },
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "calling settings reuse only the owner's verified agent and let them turn calls off offline",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const owner = crypto.randomUUID();
    const other = crypto.randomUUID();
    const origin = "https://boli.example";
    const env = {
      PUBLIC_URL: origin,
      SARVAM_DISPATCH_KEY: "s".repeat(40),
      LIVE_CALLS: "true",
      SARVAM_DAILY_LIMIT: "5",
    };
    const profile = {
      org: "org",
      workspace: "workspace",
      agent: "demo",
      version: 2,
      key: "saved-workspace-credential",
      connection: "original-line",
      caller: "+12025550123",
      dailyLimit: 1,
      live: false,
    };
    let online = true;
    const checks: string[] = [];
    const send = (async (url, init) => {
      checks.push(String(url));
      expect(init?.method ?? "GET").toBe("GET");
      expect(new Headers(init?.headers).get("X-API-Key")).toBe(profile.key);
      if (!online) throw Error("Sarvam offline");
      return Response.json({ reference_id: "test", url: "wss://apps.sarvam.ai/test" });
    }) as typeof fetch;
    const service = () => voiceProfilesFor(db, env, undefined, send);
    // Each request has fresh rate-limit state. All share the same encrypted database row.
    const request = (
      body?: object,
      uid: string = owner,
      path = body ? "voice/calling" : "voice",
    ) => {
      const auth = {
        api: { getSession: async () => (uid ? { user: { id: uid } } : null) },
      } as unknown as Auth;
      const api = surveys(
        db,
        auth,
        origin,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        service(),
      );
      return api.request(`/workspace/${path}`, {
        method: body ? "POST" : "GET",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
    };
    const read = async () => {
      const current = (await (await request()).json()) as { revision: string };
      expect(current).toMatchObject({ dailyLimitMax: 5, profile: { agent: profile.agent } });
      expect(JSON.stringify(current)).not.toContain(profile.key);
      return current;
    };
    try {
      await migrate(db);
      await db.insert(user).values(
        [owner, other].map((id) => ({
          id,
          name: "QA",
          email: `${id}@example.test`,
        })),
      );
      expect((await request({ profile }, owner, "voice")).status).toBe(200);
      const enable = { revision: (await read()).revision, live: true, dailyLimit: 1 };
      expect((await request(enable, "")).status).toBe(401);
      expect((await request(enable, other)).status).toBe(409);
      expect((await request({ ...enable, revision: undefined })).status).toBe(400);
      for (const extra of [
        { key: "new" },
        { agent: "new" },
        { caller: "+12025550155" },
        { profile },
      ])
        expect((await request({ ...enable, ...extra })).status).toBe(400);
      for (const dailyLimit of [0, 1.5, "2", 6, 1001])
        expect((await request({ ...enable, dailyLimit })).status).toBe(400);
      env.LIVE_CALLS = "false";
      expect((await request(enable)).status).toBe(403);
      env.LIVE_CALLS = "true";
      expect(checks).toHaveLength(1);
      const response = await request(enable);
      expect(response.status).toBe(200);
      expect(await response.text()).not.toContain(profile.key);
      const enabled = await read();
      expect(enabled.revision).not.toBe(enable.revision);
      expect(enabled).toMatchObject({ profile: { live: true, dailyLimit: 1 } });
      expect((await request(enable)).status).toBe(409);
      expect(checks).toHaveLength(2);

      const increase = { ...enable, revision: enabled.revision, dailyLimit: 5 };
      online = false;
      expect((await request(increase)).status).toBe(400);
      expect(await read()).toEqual(enabled);
      online = true;
      expect((await request(increase)).status).toBe(200);
      const increased = await read();
      expect(increased.revision).not.toBe(enabled.revision);
      expect(increased).toMatchObject({ profile: { live: true, dailyLimit: 5 } });
      expect(await service().environment(owner)).toMatchObject({
        SARVAM_API_KEY: profile.key,
        SARVAM_AGENT_PHONE: profile.caller,
        SARVAM_CONNECTION_ID: profile.connection,
        SARVAM_DAILY_LIMIT: "5",
        LIVE_CALLS: "true",
      });
      online = false;
      expect(
        (await request({ ...increase, revision: increased.revision, live: false })).status,
      ).toBe(200);
      expect(await read()).toMatchObject({ profile: { live: false, dailyLimit: 5 } });
      expect(await service().environment(other)).toBeUndefined();
      expect(checks).toHaveLength(4);
      for (const url of checks)
        expect(url).toEndWith("/apps/demo/url?interaction_type=call&version=2");

      const saved = await read();
      const next = { revision: saved.revision, version: 3 };
      const update = (body: object, uid: string = owner) => request(body, uid, "voice/version");
      expect((await update(next, "")).status).toBe(401);
      expect((await update(next, other)).status).toBe(409);
      for (const patch of [
        { version: 0 },
        { version: 1.5 },
        { key: "other" },
        { agent: "other" },
        { workspace: "other" },
        { live: true },
        { dailyLimit: 1 },
        { caller: "+12025550155" },
      ])
        expect((await update({ ...next, ...patch })).status).toBe(400);
      expect(checks).toHaveLength(4);
      expect((await update(next)).status).toBe(400);
      expect(await read()).toEqual(saved);
      online = true;
      expect((await update(next)).status).toBe(200);
      expect(checks.at(-1)).toEndWith("/apps/demo/url?interaction_type=call&version=3");
      expect(await read()).toMatchObject({ profile: { version: 3, live: false, dailyLimit: 5 } });
      expect((await update(next)).status).toBe(409);
      expect(await service().environment(owner)).toMatchObject({
        SARVAM_APP_VERSION: "3",
        SARVAM_API_KEY: profile.key,
        SARVAM_AGENT_PHONE: profile.caller,
        SARVAM_CONNECTION_ID: profile.connection,
      });
    } finally {
      await db.$client.close();
    }
  },
);
