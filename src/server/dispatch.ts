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

import { createHash } from "node:crypto";
import {
  and,
  asc,
  count,
  eq,
  gt,
  inArray,
  isNotNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { canAskParticipation, phoneCompatible } from "../builder";
import { windowError, type Zone } from "../campaign-plan";
import { missedCall, type RetrySettings, retryIntervals } from "../retries";
import { hasCalling, type Survey, surveyVersion } from "../shared";
import type { Database } from "./db";
import {
  allowedHours,
  digest,
  localTime,
  openPhone,
  policy,
  routeBinding,
  sealPhone,
} from "./dispatch-policy";
import { phone, settings } from "./sarvam";
import {
  calls,
  campaigns,
  dispatchInvitations as invites,
  dispatchJobs as jobs,
  dispatchSuppressions as suppressions,
  syncState,
  voiceProfiles,
} from "./schema";
import { lockActiveSurvey } from "./survey-access";

export type DispatchTx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DispatchJob = typeof jobs.$inferSelect;

export function dispatchConfig(env: NodeJS.ProcessEnv) {
  if (env.LIVE_CALLS !== "true") return;
  const route = settings.parse(env);
  if (env.SARVAM_TURN_TOOLS === "true") z.string().trim().min(32).parse(env.SARVAM_TOOL_SECRET);
  const signed = !!env.SARVAM_CAMPAIGN_WEBHOOK_ID?.trim();
  if (signed && !env.SARVAM_CAMPAIGN_WEBHOOK_SECRET?.trim())
    throw new Error("Set the campaign webhook signing secret.");
  return {
    revision: env.BOLI_VOICE_REVISION,
    providerDnd: env.SARVAM_DND_SYNC === "true",
    ownerId: z.string().trim().min(1).parse(env.BOLI_OPERATOR_ID),
    key: z.string().trim().min(32).parse(env.SARVAM_DISPATCH_KEY),
    binding: routeBinding(route, env),
    appId: route.SARVAM_APP_ID,
    agentVersion: route.SARVAM_APP_VERSION,
    turnTools: env.SARVAM_TURN_TOOLS === "true",
    signed,
    ...policy(env),
  };
}
export type DispatchConfig = NonNullable<ReturnType<typeof dispatchConfig>>;
export function phoneHash(config: DispatchConfig, value: string) {
  return digest(config.key, "recipient", [config.ownerId, phone.parse(value)]);
}
export function callbackToken(config: DispatchConfig, jobId: string) {
  return digest(config.key, "receipt", [config.ownerId, jobId]);
}

// One short PostgreSQL critical section, shared by all web and worker replicas.
// External reads and sends happen outside this lock.
export async function dispatchLock(tx: DispatchTx) {
  await tx.execute(sql`select pg_advisory_xact_lock(2189912)`);
}

export async function addSuppression(tx: DispatchTx, ownerId: string, phoneHash: string) {
  await dispatchLock(tx);
  await tx.insert(suppressions).values({ ownerId, phoneHash }).onConflictDoNothing();
  await tx
    .update(invites)
    .set(clearRetry)
    .where(
      and(
        eq(invites.phoneHash, phoneHash),
        isNotNull(invites.retryUntil),
        inArray(
          invites.jobId,
          tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.ownerId, ownerId)),
        ),
      ),
    );
  const affected = await tx
    .select({ id: jobs.id })
    .from(jobs)
    .innerJoin(invites, eq(jobs.id, invites.jobId))
    .where(
      and(
        eq(jobs.ownerId, ownerId),
        eq(invites.phoneHash, phoneHash),
        eq(jobs.kind, "campaign"),
        gt(jobs.end, new Date()),
        or(
          eq(jobs.phase, "poll"),
          and(eq(jobs.phase, "upload"), inArray(jobs.state, ["sending", "uncertain"])),
        ),
        notInArray(jobs.state, ["blocked", "rejected", "finished"]),
      ),
    );
  if (affected.length)
    await tx
      .update(jobs)
      .set({ reason: "Suppression after handoff. Verify the campaign in Sarvam." })
      .where(
        inArray(
          jobs.id,
          affected.map((a) => a.id),
        ),
      );
  return affected.length;
}

export async function suppressRun(tx: DispatchTx, runId: string) {
  const [row] = await tx
    .select({ owner: jobs.ownerId, hash: invites.phoneHash })
    .from(invites)
    .innerJoin(jobs, eq(jobs.id, invites.jobId))
    .where(eq(invites.runId, runId));
  if (row) await addSuppression(tx, row.owner, row.hash);
}

export const clearRetry = { encryptedPhone: null, retryAt: null, retryUntil: null };
export const retryFields = {
  maxRetries: z.number().int().min(0).max(3).optional(),
  retryMinutes: z.union(retryIntervals.map((n) => z.literal(n))).optional(),
};

export async function purgePhones(tx: DispatchTx, id: string) {
  await tx.update(invites).set(clearRetry).where(eq(invites.jobId, id));
}

// A verified callback can precede the synchronous dispatch receipt.
export async function settleDispatch(tx: DispatchTx, jobId: string, attemptId: string) {
  await tx
    .update(jobs)
    .set({
      state: "finished",
      providerAttemptId: attemptId,
      leaseId: null,
      leaseUntil: null,
      reason: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.kind, "direct"),
        inArray(jobs.state, ["sending", "submitted", "uncertain"]),
      ),
    );
}

type Consent = Partial<RetrySettings> & {
  id: string;
  agentBinding?: string;
  participationFieldId?: string;
  consent: true;
};
type Direct = Consent & { phone: string; retryOf?: string };
type Batch = Consent & { phones: string[]; name: string; start: Date; end: Date; timezone: Zone };
type Request = Direct | Batch;

export function validParticipation(survey: Survey, id?: string | null) {
  if (id == null) return true;
  const field = survey.fields?.[0];
  return field?.id === id && canAskParticipation(field);
}

type Review = Pick<
  DispatchJob,
  | "id"
  | "surveyId"
  | "ownerId"
  | "kind"
  | "binding"
  | "turnTools"
  | "participationFieldId"
  | "start"
  | "end"
  | "timezone"
  | "approvedAt"
  | "expiresAt"
  | "agentVersion"
  | "appId"
  | "maxRetries"
  | "retryMinutes"
  | "retryOf"
>;
export function approvalHash(
  config: DispatchConfig,
  job: Review,
  survey: Survey,
  hashes: string[],
  name?: string,
) {
  return digest(config.key, "approved-call-v1", [
    job.id,
    job.kind,
    job.ownerId,
    job.surveyId,
    job.agentVersion,
    job.appId,
    job.binding,
    job.turnTools,
    job.participationFieldId,
    job.start,
    job.end,
    job.timezone,
    job.approvedAt,
    job.expiresAt,
    name ?? null,
    hashes.toSorted(),
    survey.language,
    survey.title,
    survey.questions,
    survey.fields ?? null,
    ...(job.maxRetries || job.retryOf ? [job.maxRetries, job.retryMinutes, job.retryOf] : []),
  ]);
}

type Failure = { code: 400 | 403 | 409 | 429 | 503; error: string; lineBusy?: boolean };
export function syncScope(scope: string, config?: DispatchConfig) {
  return config?.revision ? `${scope}:${config.ownerId}:${config.revision}` : scope;
}
async function pauseReason(db: DispatchTx | Database, config: DispatchConfig) {
  const dnd = syncScope("dnd", config);
  const rows = await db
    .select()
    .from(syncState)
    .where(inArray(syncState.scope, ["worker", dnd]));
  const fresh = (key: string, age: number) => {
    const row = rows.find((r) => r.scope === key);
    return (
      row?.cursor &&
      !row.lastError &&
      Date.now() - row.cursor.getTime() < age &&
      row.cursor.getTime() <= Date.now() + 5000
    );
  };
  if (!fresh("worker", 90000)) return "The dispatch worker is offline. Calls are paused.";
  if (config.providerDnd && !fresh(dnd, 600000))
    return "The do-not-call sync is out of date. Calls are paused.";
}

export async function eligibility(
  tx: DispatchTx,
  config: DispatchConfig,
  job: Review,
  hashes: string[],
  now: Date,
): Promise<Failure | undefined> {
  if (
    job.ownerId !== config.ownerId ||
    job.binding !== config.binding ||
    job.agentVersion !== config.agentVersion ||
    job.appId !== config.appId ||
    job.turnTools !== config.turnTools
  )
    return { code: 409, error: "Calling setup changed. Review the agent and caller again." };
  if (job.expiresAt <= now || job.approvedAt > now)
    return { code: 409, error: "The call approval expired. Review the request again." };
  if (config.revision) {
    const [current] = await tx
      .select({ revision: voiceProfiles.revision })
      .from(voiceProfiles)
      .where(eq(voiceProfiles.userId, job.ownerId));
    if (current?.revision !== config.revision)
      return { code: 409, error: "Calling setup changed. Review the agent and caller again." };
  }
  const paused = await pauseReason(tx, config);
  if (paused) return { code: 503, error: paused };
  const direct = job.kind === "direct";
  const start = direct ? now : job.start;
  const end = direct ? new Date(now.getTime() + 1000) : job.end;
  if (!allowedHours(config, start, end) || localTime(start).day !== localTime(job.start).day)
    return {
      code: 400,
      error: `Use calling hours ${config.from}–${config.to} IST on a single day.`,
    };
  if (hashes.length > config.cohortLimit)
    return { code: 400, error: `Limit this list to ${config.cohortLimit} recipients.` };
  const [stop] = await tx
    .select({ id: suppressions.phoneHash })
    .from(suppressions)
    .where(and(eq(suppressions.ownerId, config.ownerId), inArray(suppressions.phoneHash, hashes)))
    .limit(1);
  if (stop)
    return { code: 409, error: "A recipient is on the do-not-call list. No calls submitted." };
  const others = and(
    eq(jobs.ownerId, job.ownerId),
    ne(jobs.id, job.id),
    notInArray(jobs.state, ["blocked", "rejected"]),
  );
  const active = and(others, ne(jobs.state, "finished"));
  const overlap = and(lt(jobs.start, end), gt(jobs.end, start));
  // An unresolved direct dial and an ambiguous upload keep their recipient hold,
  // even if the original calling window has passed.
  const [duplicate] = await tx
    .select({ id: jobs.id })
    .from(invites)
    .innerJoin(jobs, eq(jobs.id, invites.jobId))
    .where(
      and(
        active,
        inArray(invites.phoneHash, hashes),
        or(overlap, eq(jobs.kind, "direct"), eq(jobs.state, "uncertain")),
      ),
    )
    .limit(1);
  if (duplicate)
    return {
      code: 409,
      error: "A recipient already has a scheduled or unresolved call. Check call history first.",
    };
  // Each scheduled campaign reserves the complete 1 call/s line for its window.
  const [busy] = await tx
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        others,
        or(
          and(active, eq(jobs.kind, "campaign"), overlap),
          direct
            ? and(eq(jobs.kind, "direct"), gt(jobs.sentAt, new Date(now.getTime() - 1000)))
            : undefined,
        ),
      ),
    )
    .limit(1);
  if (busy)
    return {
      code: 429,
      lineBusy: true,
      error: "The calling line is already reserved for this time.",
    };
  const [usage] = await tx
    .select({ n: sql<number>`coalesce(sum(${jobs.recipients}),0)::int` })
    .from(jobs)
    .where(and(others, eq(jobs.budgetDay, localTime(start).day)));
  if ((usage?.n ?? 0) + hashes.length > config.dayLimit)
    return { code: 429, error: "The daily calling budget would be exceeded." };
}

async function reserve(
  c: Context,
  db: Database,
  config: DispatchConfig,
  survey: Survey,
  input: Request,
) {
  const result = await db.transaction(async (tx) => {
    await dispatchLock(tx);
    return reserveLocked(tx, config, survey, input);
  });
  if ("error" in result) return c.json({ error: result.error }, result.code);
  return c.json({ id: input.id.toLowerCase(), status: result.status }, result.code);
}

async function reserveLocked(
  tx: DispatchTx,
  config: DispatchConfig,
  survey: Survey,
  input: Request,
) {
  const batch = "phones" in input;
  if (!input.consent || !validParticipation(survey, input.participationFieldId))
    return { code: 400, error: "Check permission and the first consent question." } as const;
  if (input.agentBinding !== config.binding)
    return { code: 409, error: "Review the current agent and caller before calling." } as const;
  if (!hasCalling(survey.language) || !phoneCompatible(survey.fields))
    return { code: 400, error: "This survey cannot be called." } as const;
  const phones = batch ? input.phones : [input.phone];
  const hashes = phones.map((value) => phoneHash(config, value));
  const id = input.id.toLowerCase();
  const now = new Date();
  const original = await lockActiveSurvey(tx, config.ownerId, survey.id);
  const saved = surveyVersion(original, survey.language);
  if (!saved) return { code: 403, error: "This survey is unavailable." } as const;
  const [previous] = await tx.select().from(jobs).where(eq(jobs.id, id));
  const approvedAt = previous?.approvedAt ?? now;
  const start = batch ? input.start : approvedAt;
  const end = batch ? input.end : new Date(start.getTime() + 1000);
  const expiresAt = batch
    ? new Date(Math.min(approvedAt.getTime() + 600000, start.getTime() - 20000))
    : new Date(approvedAt.getTime() + 120000);
  const job: Review = {
    id,
    kind: batch ? "campaign" : "direct",
    maxRetries: input.maxRetries ?? 0,
    retryMinutes: input.retryMinutes ?? 30,
    retryOf: batch ? null : (input.retryOf?.toLowerCase() ?? null),
    ownerId: config.ownerId,
    surveyId: saved.id,
    agentVersion: config.agentVersion,
    appId: config.appId,
    binding: config.binding,
    turnTools: config.turnTools,
    participationFieldId:
      input.participationFieldId ?? (saved.fields?.[0]?.participation ? saved.fields[0].id : null),
    approvedAt,
    expiresAt,
    start,
    end,
    timezone: batch ? input.timezone : "Asia/Kolkata",
  };
  const approval = approvalHash(config, job, saved, hashes, batch ? input.name : undefined);
  if (previous) {
    if (previous.approval !== approval)
      return { code: 409, error: "This request ID belongs to a different approval." } as const;
    return { code: 200, status: previous.state } as const;
  }
  const parent = job.retryOf
    ? await retryParent(tx, config, job.retryOf, job.surveyId, hashes[0] ?? "")
    : undefined;
  if (job.retryOf) {
    if (!parent || (parent.call.surveyLanguage && parent.call.surveyLanguage !== saved.language))
      return {
        code: 409,
        error: "Check the original number and the latest call status before trying again.",
      } as const;
  }
  const timing = batch ? windowError(start, end, phones.length) : undefined;
  if (timing) return { code: 400, error: timing } as const;
  const denied = await eligibility(tx, config, job, hashes, now);
  if (denied) return denied;
  const seriesId = parent?.invite.seriesId ?? parent?.invite.runId;
  const records = phones.map((value) => {
    const runId = crypto.randomUUID();
    return {
      jobId: id,
      runId,
      seriesId: seriesId ?? runId,
      retryUntil: job.maxRetries ? new Date(end.getTime() + 24 * 3600000) : null,
      phoneHash: phoneHash(config, value),
      encryptedPhone: sealPhone(config.key, runId, value),
    };
  });
  const callbackHash = createHash("sha256").update(callbackToken(config, id)).digest("hex");
  const base = {
    id,
    surveyId: saved.id,
    surveyLanguage: saved.language,
    agentVersion: config.agentVersion,
    callbackHash,
  };
  const reservation = batch
    ? await tx
        .insert(campaigns)
        .values({
          ...base,
          name: input.name,
          start,
          end,
          signed: config.signed,
          recipients: phones.length,
          status: "queued",
        })
        .onConflictDoNothing()
        .returning({ id: campaigns.id })
    : await tx
        .insert(calls)
        .values({ ...base, runId: records[0]?.runId, mode: "phone", status: "pending" })
        .onConflictDoNothing()
        .returning({ id: calls.id });
  if (!reservation.length) return { code: 409, error: "This request already exists." } as const;
  await tx.insert(jobs).values({
    ...job,
    approval,
    budgetDay: localTime(start).day,
    recipients: phones.length,
    phase: batch ? "create" : "dial",
    state: "queued",
    dueAt: now,
  });
  await tx.insert(invites).values(records);
  if (parent)
    await tx.update(invites).set(clearRetry).where(eq(invites.runId, parent.invite.runId));
  return { code: 202, status: "queued" } as const;
}
export function queueDirect(
  c: Context,
  db: Database,
  config: DispatchConfig,
  survey: Survey,
  input: Direct,
) {
  return reserve(c, db, config, survey, input);
}
export function queueCampaign(
  c: Context,
  db: Database,
  config: DispatchConfig,
  survey: Survey,
  input: Batch,
) {
  return reserve(c, db, config, survey, input);
}

export function dispatchRoutes(
  db: Database,
  resolve: (uid: string) => Promise<DispatchConfig | undefined>,
) {
  const api = new Hono<{ Variables: { userId: string } }>();
  const path = "/workspace/dispatch";
  api.get(path, async (c) => {
    const config = await resolve(c.get("userId"));
    if (!config || c.get("userId") !== config.ownerId)
      return c.json({ error: "Dispatch disabled." }, 403);
    const [num] = await db
      .select({ n: count() })
      .from(suppressions)
      .where(eq(suppressions.ownerId, config.ownerId));
    const rows = await db
      .select({ state: jobs.state, phase: jobs.phase, n: count() })
      .from(jobs)
      .where(eq(jobs.ownerId, config.ownerId))
      .groupBy(jobs.state, jobs.phase);
    const total = (states: string[]) =>
      rows.reduce(
        (sum, r) =>
          sum +
          (states.includes(r.state) && (r.phase !== "poll" || r.state === "review") ? r.n : 0),
        0,
      );
    const [analytics] = await db
      .select()
      .from(syncState)
      .where(eq(syncState.scope, syncScope("analytics", config)));
    const reason = await pauseReason(db, config);
    return c.json({
      lastSync: analytics?.cursor,
      syncError: analytics?.lastError,
      reason,
      suppressed: num?.n ?? 0,
      uncertain: total(["uncertain", "review"]),
      pending: total(["queued", "leased", "sending"]),
      dayLimit: config.dayLimit,
      cohortLimit: config.cohortLimit,
      callingHours: `${config.from}–${config.to} IST`,
      paused: !!reason,
    });
  });
  api.post(`${path}/suppress`, async (c) => {
    const config = await resolve(c.get("userId"));
    if (!config || c.get("userId") !== config.ownerId)
      return c.json({ error: "Dispatch disabled." }, 403);
    const input = z.object({ phone }).safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Enter a phone number with country code." }, 400);
    const reviewCampaigns = await db.transaction((tx) =>
      addSuppression(tx, config.ownerId, phoneHash(config, input.data.phone)),
    );
    return c.json({ ok: true, reviewCampaigns });
  });
  return api;
}

export async function recoverCohort(tx: DispatchTx, jobId: string) {
  await tx
    .update(jobs)
    .set({ phase: "poll", state: "queued", dueAt: new Date(), reason: null, updatedAt: new Date() })
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.kind, "campaign"),
        eq(jobs.phase, "upload"),
        eq(jobs.state, "uncertain"),
      ),
    );
}

// A successor is allowed only for a verified miss, for the same recipient and
// survey. Recheck at handoff because late reports can supersede a missed call.
export async function retryParent(
  tx: DispatchTx,
  config: DispatchConfig,
  id: string,
  surveyId: string,
  hash: string,
  successor?: string,
) {
  const [parent] = await tx
    .select({ call: calls, invite: invites, job: jobs })
    .from(calls)
    .innerJoin(invites, eq(calls.runId, invites.runId))
    .innerJoin(jobs, eq(jobs.id, invites.jobId))
    .where(
      and(
        eq(calls.id, id),
        eq(calls.surveyId, surveyId),
        eq(jobs.surveyId, surveyId),
        eq(jobs.ownerId, config.ownerId),
        eq(invites.phoneHash, hash),
      ),
    );
  if (
    !parent?.call.finishedAt ||
    !parent.call.attemptId ||
    !missedCall(parent.call) ||
    ["blocked", "rejected", "uncertain"].includes(parent.job.state)
  )
    return;
  const [child] = await tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.retryOf, id));
  if (child?.id !== successor) return;
  const [other] = await tx
    .select({ id: calls.id })
    .from(calls)
    .innerJoin(invites, eq(invites.runId, calls.runId))
    .where(
      and(
        eq(invites.phoneHash, hash),
        eq(calls.surveyId, surveyId),
        ne(calls.id, id),
        successor ? ne(calls.id, successor) : undefined,
        or(
          eq(invites.runId, parent.invite.runId),
          gt(calls.createdAt, parent.call.createdAt),
          and(
            eq(invites.seriesId, parent.invite.seriesId ?? parent.invite.runId),
            eq(calls.status, "connected"),
          ),
        ),
      ),
    )
    .limit(1);
  if (!other) return parent;
}

// Run at most one retry per worker tick. The parent is consumed in the same
// transaction that creates the new, independently accounted direct call.
export async function queueDueRetry(db: Database, config: DispatchConfig) {
  const now = new Date();
  const due = and(eq(jobs.ownerId, config.ownerId), lte(invites.retryAt, now));
  const [candidate] = await db
    .select({ runId: invites.runId })
    .from(invites)
    .innerJoin(jobs, eq(jobs.id, invites.jobId))
    .where(due)
    .orderBy(asc(invites.retryAt))
    .limit(1);
  if (!candidate) return;
  await db.transaction(async (tx) => {
    await dispatchLock(tx);
    const where = eq(invites.runId, candidate.runId);
    const [row] = await tx
      .select({ invite: invites, job: jobs, call: calls })
      .from(invites)
      .innerJoin(jobs, eq(jobs.id, invites.jobId))
      .innerJoin(calls, eq(calls.runId, invites.runId))
      .where(and(due, where))
      .for("update", { of: invites });
    const cancel = () => tx.update(invites).set(clearRetry).where(where);
    if (!row) return;
    const { invite, job, call } = row;
    if (
      !invite.retryUntil ||
      invite.retryUntil <= now ||
      !invite.encryptedPhone ||
      !job.maxRetries ||
      job.binding !== config.binding ||
      job.turnTools !== config.turnTools ||
      job.agentVersion !== config.agentVersion ||
      job.appId !== config.appId ||
      !missedCall(call) ||
      !call.finishedAt ||
      now.getTime() < call.finishedAt.getTime() + job.retryMinutes * 60000
    )
      return void (await cancel());
    if (!allowedHours(config, now, new Date(now.getTime() + 1000))) {
      const { day, time } = localTime(now);
      const next = new Date(`${day}T${config.from}:00+05:30`);
      if (time >= config.from) next.setUTCDate(next.getUTCDate() + 1);
      if (next >= invite.retryUntil) return void (await cancel());
      await tx.update(invites).set({ retryAt: next }).where(where);
      return;
    }
    const original = await lockActiveSurvey(tx, config.ownerId, job.surveyId);
    const survey = surveyVersion(original, call.surveyLanguage);
    const [campaign] =
      job.kind === "campaign"
        ? await tx
            .select({ name: campaigns.name, status: campaigns.status })
            .from(campaigns)
            .where(eq(campaigns.id, job.id))
        : [];
    const hashes = await tx
      .select({ hash: invites.phoneHash })
      .from(invites)
      .where(eq(invites.jobId, job.id));
    if (
      campaign?.status.startsWith("paused") ||
      campaign?.status.startsWith("cancelled") ||
      !survey ||
      approvalHash(
        config,
        job,
        survey,
        hashes.map((r) => r.hash),
        campaign?.name,
      ) !== job.approval
    )
      return void (await cancel());
    let phone: string;
    try {
      phone = openPhone(config.key, invite.runId, invite.encryptedPhone);
    } catch {
      return void (await cancel());
    }
    const result = await reserveLocked(tx, config, survey, {
      id: crypto.randomUUID(),
      agentBinding: config.binding,
      phone,
      consent: true,
      participationFieldId: job.participationFieldId ?? undefined,
      retryOf: call.id,
      maxRetries: job.maxRetries - 1,
      retryMinutes: job.retryMinutes,
    });
    if ("error" in result) {
      if (result.code === 503 || ("lineBusy" in result && result.lineBusy)) {
        await tx
          .update(invites)
          .set({ retryAt: new Date(now.getTime() + (result.code === 503 ? 60000 : 1500)) })
          .where(where);
      } else await cancel();
    }
  });
}
