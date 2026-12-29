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

import { and, eq, notInArray } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { Database } from "./db";
import { dispatchLock } from "./dispatch";
import { digest, openValue, sealValue } from "./dispatch-policy";
import { phone, settings } from "./sarvam";
import { dispatchJobs, voiceProfiles } from "./schema";

const identifier = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,128}$/);
const calling = {
  dailyLimit: z.number().int().min(1).max(1000),
  live: z.boolean(),
};
const shape = z.strictObject({
  org: identifier,
  workspace: identifier,
  agent: identifier,
  version: z.number().int().positive(),
  connection: identifier,
  caller: phone,
  key: z
    .string()
    .trim()
    .regex(/^[!-~]{1,1024}$/),
  ...calling,
});
type Row = typeof voiceProfiles.$inferSelect;
type VoiceEnv = { Variables: { userId: string } };
function context(env: NodeJS.ProcessEnv, userId: string, revision: string) {
  const secret = env.SARVAM_DISPATCH_KEY?.trim();
  if (!secret || secret.length < 32) throw new Error("Voice profile storage unavailable");
  return digest(secret, "voice-profile-v1", [userId, revision]);
}
function read(row: Row, env: NodeJS.ProcessEnv) {
  return shape.parse(
    JSON.parse(openValue(context(env, row.userId, row.revision), row.userId, row.encryptedConfig)),
  );
}

// Never spread deployment credentials into a personal route. These agents use
// survey_answers extraction and a different inline callback token for every job.
export function voiceEnvironment(row: Row, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const profile = read(row, env);
  return {
    BOLI_OPERATOR_ID: row.userId,
    BOLI_VOICE_REVISION: row.revision,
    PUBLIC_URL: env.PUBLIC_URL,
    SARVAM_DISPATCH_KEY: env.SARVAM_DISPATCH_KEY,
    LIVE_CALLS: profile.live && env.LIVE_CALLS === "true" ? "true" : "false",
    SARVAM_REHEARSAL: env.SARVAM_REHEARSAL,
    SARVAM_CALL_FROM: env.SARVAM_CALL_FROM,
    SARVAM_CALL_TO: env.SARVAM_CALL_TO,
    SARVAM_COHORT_LIMIT: String(
      Math.min(profile.dailyLimit, Number(env.SARVAM_COHORT_LIMIT || 1000)),
    ),
    SARVAM_DAILY_LIMIT: String(
      Math.min(profile.dailyLimit, Number(env.SARVAM_DAILY_LIMIT || 1000)),
    ),
    SARVAM_DND_SYNC: "true",
    SARVAM_TURN_TOOLS: "false",
    SARVAM_ORG_ID: profile.org,
    SARVAM_WORKSPACE_ID: profile.workspace,
    SARVAM_APP_ID: profile.agent,
    SARVAM_APP_VERSION: String(profile.version),
    SARVAM_CONNECTION_ID: profile.connection,
    SARVAM_AGENT_PHONE: profile.caller,
    SARVAM_API_KEY: profile.key,
  };
}

export function voiceProfilesFor(
  db: Database,
  env: NodeJS.ProcessEnv,
  operator?: string,
  send: typeof fetch = fetch,
) {
  const routes = new Hono<VoiceEnv>();
  // A developer can verify a workspace key on loopback without a public webhook.
  // Outbound jobs and rehearsal still require the normal HTTPS configuration.
  const local =
    env.NODE_ENV === "development" &&
    env.HOST === "127.0.0.1" &&
    env.LIVE_CALLS === "false" &&
    /^http:\/\/(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?$/.test(env.PUBLIC_URL ?? "");
  const canDial = () => !local && env.LIVE_CALLS === "true";
  const dailyLimitMax = () =>
    Math.min(
      1000,
      z.coerce
        .number()
        .int()
        .positive()
        .parse(env.SARVAM_DAILY_LIMIT || 1000),
    );
  const available =
    (env.SARVAM_DISPATCH_KEY?.trim().length ?? 0) >= 32 &&
    (local || settings.shape.PUBLIC_URL.safeParse(env.PUBLIC_URL).success);
  async function lookup(uid: string) {
    const [row] = await db.select().from(voiceProfiles).where(eq(voiceProfiles.userId, uid));
    return row;
  }
  async function environment(uid: string) {
    if (!available || uid === operator) return;
    const row = await lookup(uid);
    if (row) {
      if (Date.now() - row.updatedAt.getTime() > 12 * 3600000)
        await db
          .update(voiceProfiles)
          .set({ updatedAt: new Date() })
          .where(eq(voiceProfiles.revision, row.revision));
      return voiceEnvironment(row, env);
    }
  }
  routes.get("/", async (c) => {
    const uid = c.get("userId");
    if (uid === operator) return c.json({ managed: true, live: canDial() });
    if (!available) return c.json({ available: false });
    const row = await lookup(uid);
    const profile = row && read(row, env);
    const max = dailyLimitMax();
    return c.json({
      available: true,
      local: local || undefined,
      canDial: canDial(),
      dailyLimitMax: max,
      revision: row?.revision,
      profile: profile && {
        ...profile,
        key: undefined,
        dailyLimit: Math.min(profile.dailyLimit, max),
      },
    });
  });
  const attempts = new Map<string, number>();
  routes.post("/", async (c) => {
    const uid = c.get("userId");
    if (uid === operator || !available)
      return c.json({ error: "Voice settings are managed by the deployment." }, 403);
    const body = z
      .strictObject({ revision: z.uuid().optional(), profile: shape.nullable() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      return c.json(
        { error: "Check the workspace key, IDs, version, number and daily limit." },
        400,
      );
    const { profile, revision } = body.data;
    return save(c, revision, profile, true);
  });
  routes.post("/version", async (c) => {
    const uid = c.get("userId");
    if (uid === operator || !available)
      return c.json({ error: "Voice settings are managed by the deployment." }, 403);
    const body = z
      .strictObject({ revision: z.uuid(), version: shape.shape.version })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "Enter a valid agent version." }, 400);
    const { revision, version } = body.data;
    const row = await lookup(uid);
    if (!row || row.revision !== revision)
      return c.json({ error: "Voice settings changed. Reload before editing." }, 409);
    // The verification destination and credential always come from the same saved row.
    return save(c, revision, { ...read(row, env), version }, true);
  });
  routes.post("/calling", async (c) => {
    const uid = c.get("userId");
    if (uid === operator || !available)
      return c.json({ error: "Voice settings are managed by the deployment." }, 403);
    const body = z
      .strictObject({ revision: z.uuid(), ...calling })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "Check the calling settings and daily limit." }, 400);
    const { revision, live, dailyLimit } = body.data;
    const row = await lookup(uid);
    if (!row || row.revision !== revision)
      return c.json({ error: "Voice settings changed. Reload before editing." }, 409);
    // Only the owner’s saved route can be used here. Never accept a replacement
    // key, agent or phone line without a full connection verification.
    const current = read(row, env);
    const verify = live && (!current.live || dailyLimit > current.dailyLimit);
    return save(c, revision, { ...current, live, dailyLimit }, verify);
  });
  async function save(
    c: Context<VoiceEnv>,
    revision: string | undefined,
    profile: z.infer<typeof shape> | null,
    verify: boolean,
  ) {
    const uid = c.get("userId");
    if (profile?.live && !canDial())
      return c.json({ error: "Live calls are off for this deployment." }, 403);
    if (profile && profile.dailyLimit > dailyLimitMax())
      return c.json({ error: "Daily limit exceeds the maximum set by the host." }, 400);
    if (profile && verify) {
      if (Date.now() - (attempts.get(uid) ?? 0) < 5000)
        return c.json({ error: "Wait five seconds before testing another key." }, 429);
      attempts.set(uid, Date.now());
      setTimeout(() => attempts.delete(uid), 5000).unref();
      // Request only an SDK connection grant. Never start a stream or dial a number.
      const path =
        "/orgs/" +
        profile.org +
        "/workspaces/" +
        profile.workspace +
        "/apps/" +
        profile.agent +
        "/url";
      try {
        const res = await send(
          "https://apps.sarvam.ai/api/app-runtime" +
            path +
            "?interaction_type=call&version=" +
            profile.version,
          {
            headers: { "X-API-Key": profile.key },
            redirect: "error",
            signal: AbortSignal.timeout(10000),
          },
        );
        if (
          !res.ok ||
          !z
            .object({ url: z.string().startsWith("wss://"), reference_id: z.string().min(1) })
            .safeParse(await res.json()).success
        )
          throw new Error();
      } catch {
        return c.json(
          {
            error:
              "Sarvam could not verify this agent. Check the Voice Agents workspace key, IDs and committed version.",
          },
          400,
        );
      }
    }
    return db.transaction(async (tx) => {
      await dispatchLock(tx);
      const [old] = await tx.select().from(voiceProfiles).where(eq(voiceProfiles.userId, uid));
      if (old?.revision !== revision)
        return c.json({ error: "Voice settings changed. Reload before editing." }, 409);
      const [job] = await tx
        .select({ id: dispatchJobs.id })
        .from(dispatchJobs)
        .where(
          and(
            eq(dispatchJobs.ownerId, uid),
            notInArray(dispatchJobs.state, ["finished", "blocked", "rejected"]),
          ),
        )
        .limit(1);
      if (job)
        return c.json(
          { error: "Resolve outstanding calls in Call history before changing this connection." },
          409,
        );
      if (!profile) await tx.delete(voiceProfiles).where(eq(voiceProfiles.userId, uid));
      else {
        const next = crypto.randomUUID();
        const data = {
          revision: next,
          updatedAt: new Date(),
          encryptedConfig: sealValue(context(env, uid, next), uid, JSON.stringify(profile)),
        };
        await tx
          .insert(voiceProfiles)
          .values({ ...data, userId: uid })
          .onConflictDoUpdate({ target: voiceProfiles.userId, set: data });
      }
      return c.json({ ok: true });
    });
  }
  return { environment, routes, canDial };
}
