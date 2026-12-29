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

import { and, asc, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { phoneCompatible } from "../builder";
import { hasCalling, surveyVersion } from "../shared";
import { type campaignClient, describe } from "./campaigns";
import type { Database } from "./db";
import {
  approvalHash,
  callbackToken,
  clearRetry,
  type DispatchConfig,
  type DispatchJob,
  type DispatchTx,
  dispatchLock,
  eligibility,
  phoneHash,
  purgePhones,
  queueDueRetry,
  retryParent,
  validParticipation,
} from "./dispatch";
import { DispatchRejected, localTime, openPhone } from "./dispatch-policy";
import type { Dial } from "./sarvam";
import { calls, campaigns, dispatchInvitations as invites, dispatchJobs as jobs } from "./schema";
import { lockActiveSurvey } from "./survey-access";
import { createTurnSessions } from "./turns";

type Client = NonNullable<ReturnType<typeof campaignClient>>;
const leaseMs = 60000;
const later = (ms: number) => new Date(Date.now() + ms);
const release = { leaseId: null, leaseUntil: null };

async function stop(
  tx: DispatchTx,
  job: DispatchJob,
  state: "blocked" | "rejected" | "uncertain",
  reason: string,
) {
  await tx
    .update(jobs)
    .set({ ...release, state, reason, updatedAt: new Date() })
    .where(eq(jobs.id, job.id));
  await purgePhones(tx, job.id);
  if (job.kind === "direct") {
    await tx
      .update(calls)
      .set({
        status: state === "uncertain" ? "unknown" : "failed",
        finishedAt: state === "uncertain" ? null : new Date(),
      })
      .where(and(eq(calls.id, job.id), isNull(calls.finishedAt)));
  } else {
    await tx
      .update(campaigns)
      .set({ status: state === "uncertain" ? "unknown" : reason })
      .where(eq(campaigns.id, job.id));
  }
}

// Retention also runs when dialing is disabled. Expired destinations may
// never be recovered into a fresh approval or resubmitted automatically.
export async function expireDispatch(db: Database) {
  await db.update(invites).set(clearRetry).where(lte(invites.retryUntil, new Date()));
  for (;;) {
    const expired = await db.transaction(async (tx) => {
      const now = new Date();
      const rows = await tx
        .select()
        .from(jobs)
        .where(
          and(
            ne(jobs.phase, "poll"),
            or(
              and(eq(jobs.state, "sending"), lte(jobs.leaseUntil, now)),
              and(
                lte(jobs.expiresAt, now),
                or(
                  eq(jobs.state, "queued"),
                  and(eq(jobs.state, "leased"), lte(jobs.leaseUntil, now)),
                ),
              ),
            ),
          ),
        )
        .limit(25)
        .for("update", { skipLocked: true });
      for (const job of rows) {
        if (job.state === "sending")
          await stop(tx, job, "uncertain", "The worker lost its receipt. Verify in Sarvam.");
        else await stop(tx, job, "blocked", "The call approval expired before handoff.");
      }
      return rows.length;
    });
    if (expired < 25) return;
  }
}

// Only work abandoned before the sending checkpoint may be leased again.
// An expired write is a reconciliation task, never an invitation to resend.
export async function claimDispatch(db: Database, ownerId?: string) {
  return db.transaction(async (tx) => {
    const now = new Date();
    const [job] = await tx
      .select()
      .from(jobs)
      .where(
        and(
          ownerId ? eq(jobs.ownerId, ownerId) : undefined,
          or(
            and(eq(jobs.state, "queued"), lte(jobs.dueAt, now)),
            and(inArray(jobs.state, ["leased", "sending"]), lte(jobs.leaseUntil, now)),
          ),
        ),
      )
      .orderBy(sql`case when ${jobs.phase} = 'poll' then 1 else 0 end`, asc(jobs.dueAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!job) return;
    if (job.state === "sending") {
      await stop(tx, job, "uncertain", "The worker lost its receipt. Verify in Sarvam.");
      return null;
    }
    const lease = {
      state: "leased" as const,
      leaseId: crypto.randomUUID(),
      leaseUntil: later(leaseMs),
      updatedAt: now,
    };
    await tx.update(jobs).set(lease).where(eq(jobs.id, job.id));
    return { ...job, ...lease };
  });
}

type Lease = NonNullable<Awaited<ReturnType<typeof claimDispatch>>>;
function owns(job: Lease, state: "leased" | "sending") {
  return and(
    eq(jobs.id, job.id),
    eq(jobs.leaseId, job.leaseId),
    eq(jobs.phase, job.phase),
    eq(jobs.state, state),
  );
}

async function checkpoint(db: Database, config: DispatchConfig, job: Lease) {
  return db.transaction(async (tx) => {
    await dispatchLock(tx);
    const [current] = await tx.select().from(jobs).where(owns(job, "leased")).for("update");
    if (!current?.leaseUntil || current.leaseUntil <= new Date()) return;
    const original = await lockActiveSurvey(tx, current.ownerId, current.surveyId);
    const [campaign] =
      job.kind === "campaign"
        ? await tx.select().from(campaigns).where(eq(campaigns.id, job.id))
        : [];
    const records = await tx.select().from(invites).where(eq(invites.jobId, job.id));
    const hashes = records.map((r) => r.phoneHash);
    const [call] =
      job.kind === "direct" ? await tx.select().from(calls).where(eq(calls.id, job.id)) : [];
    const survey = surveyVersion(original, call?.surveyLanguage ?? campaign?.surveyLanguage);
    if (
      (current.retryOf &&
        !(await retryParent(
          tx,
          config,
          current.retryOf,
          current.surveyId,
          hashes[0] ?? "",
          current.id,
        ))) ||
      !survey ||
      !hasCalling(survey.language) ||
      !phoneCompatible(survey.fields) ||
      !validParticipation(survey, current.participationFieldId) ||
      hashes.length !== current.recipients ||
      (job.kind === "direct" &&
        (job.phase !== "dial" ||
          !call ||
          call.status !== "pending" ||
          call.surveyId !== job.surveyId ||
          call.runId !== records[0]?.runId ||
          !call.runId ||
          call.agentVersion !== config.agentVersion ||
          !!call.attemptId ||
          hashes.length !== 1)) ||
      !hashes.length ||
      new Set(hashes).size !== hashes.length ||
      (job.kind === "campaign" &&
        (!campaign ||
          campaign.surveyId !== current.surveyId ||
          campaign.agentVersion !== current.agentVersion ||
          campaign.start.getTime() !== job.start.getTime() ||
          campaign.end.getTime() !== job.end.getTime() ||
          campaign.recipients !== records.length ||
          !["create", "upload"].includes(job.phase) ||
          campaign.signed !== config.signed ||
          (campaign.providerId && job.phase === "create") ||
          (job.phase === "upload" &&
            (!campaign.providerId ||
              campaign.cohortId ||
              !["scheduled", "active"].includes(campaign.status))))) ||
      approvalHash(config, current, survey, hashes, campaign?.name) !== current.approval
    ) {
      await stop(tx, current, "blocked", "The approved survey, route or recipient list changed.");
      return;
    }
    const denied = await eligibility(tx, config, current, hashes, new Date());
    if (denied) {
      if (
        denied.code === 429 &&
        job.phase === "dial" &&
        denied.lineBusy &&
        later(1100) < current.expiresAt
      ) {
        await tx
          .update(jobs)
          .set({ ...release, state: "queued", dueAt: later(1100) })
          .where(owns(job, "leased"));
      } else await stop(tx, current, "blocked", denied.error);
      return;
    }
    let phones: string[];
    try {
      phones = records.map((r) => {
        const value = openPhone(config.key, r.runId, r.encryptedPhone ?? "");
        if (phoneHash(config, value) !== r.phoneHash) throw new Error("Destination mismatch");
        return value;
      });
    } catch {
      await stop(tx, current, "blocked", "Recipient verification failed.");
      return;
    }
    const runs = records.map((r) => r.runId);
    if (current.turnTools && job.phase !== "create") {
      const expiresAt = new Date(current.end.getTime() + 24 * 3600_000);
      await createTurnSessions(tx, {
        runIds: runs,
        survey,
        mode: "phone",
        expiresAt,
        participationFieldId: current.participationFieldId ?? undefined,
      });
    }
    if (current.expiresAt <= new Date()) {
      await stop(tx, current, "blocked", "The call approval expired before handoff.");
      return;
    }
    const sentAt = new Date();
    await tx
      .update(jobs)
      .set({ state: "sending", leaseUntil: later(leaseMs), sentAt, updatedAt: sentAt })
      .where(owns(job, "leased"));
    if (job.phase !== "create" && !current.maxRetries) await purgePhones(tx, job.id);
    return { survey, phones, runs, campaign };
  });
}

type Inspection = Awaited<ReturnType<Client["inspect"]>>;
const unavailable = "Import status unavailable. Check Sarvam.";

async function saveImport(tx: DispatchTx, job: Lease, info: Inspection, initial: boolean) {
  const { group, status, description } = info;
  const rejectedRecords = group.result?.rejected_records ?? null;
  const issue = group.status === "failed" || !!rejectedRecords;
  const stale = Date.now() > job.end.getTime() + 24 * 3600000;
  const processing =
    group.status === "processing" || (group.status === "completed" && rejectedRecords === null);
  const terminal = status === "cancelled" || status === "ended";
  const done = stale || (terminal && (!processing || status === "cancelled"));
  const state = done ? (issue || processing || !terminal ? "review" : "finished") : "queued";
  const delay = processing
    ? Date.now() < job.start.getTime()
      ? 5000
      : 60000
    : Math.max(60000, job.start.getTime() - Date.now());
  const warning = issue
    ? "Import incomplete. Check accepted recipients before any further calls."
    : state === "review"
      ? "Verify the final campaign and import state in Sarvam."
      : null;
  const rows = await tx
    .update(jobs)
    .set({
      ...release,
      phase: "poll",
      state,
      importStatus: group.status,
      rejectedRecords,
      dueAt: later(delay),
      updatedAt: new Date(),
      // Do not erase a concurrent opt-out warning when a status read succeeds.
      reason: sql`coalesce(nullif(${jobs.reason}, ${unavailable}), ${warning}::text)`,
    })
    .where(owns(job, initial ? "sending" : "leased"))
    .returning({ id: jobs.id });
  if (!rows.length) return;
  if (status === "cancelled" || group.status === "failed") await purgePhones(tx, job.id);
  await tx
    .update(campaigns)
    .set({ cohortId: group.cohort_id, status: description })
    .where(eq(campaigns.id, job.id));
}

async function poll(db: Database, job: Lease, client: Client) {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, job.id));
  try {
    if (!campaign?.providerId || !campaign.cohortId) throw new Error("Missing import receipt");
    const info = await client.inspect(campaign.providerId, campaign.cohortId);
    await db.transaction((tx) => saveImport(tx, job, info, false));
  } catch {
    const stale = Date.now() > job.end.getTime() + 24 * 3600000;
    await db
      .update(jobs)
      .set({
        ...release,
        state: stale ? "review" : "queued",
        dueAt: later(30000 + Math.random() * 5000),
        reason: sql`coalesce(${jobs.reason}, ${unavailable})`,
        updatedAt: new Date(),
      })
      .where(owns(job, "leased"));
  }
}

// Each iteration performs one externally visible step at most. The caller
// decides when to sleep. A process crash never restarts a paid submission.
export async function runDispatch(
  db: Database,
  config: DispatchConfig,
  dial: Dial,
  client: Client,
) {
  if (client.agent.binding !== config.binding) throw new Error("Dispatch route mismatch");
  await queueDueRetry(db, config);
  const job = await claimDispatch(db, config.ownerId);
  if (job === undefined) return false;
  if (job === null) return true;
  if (job.phase === "poll") {
    await poll(db, job, client);
    return true;
  }
  const request = await checkpoint(db, config, job);
  if (!request) return true;
  const { phones, runs, campaign, survey } = request;
  const token = callbackToken(config, job.id);
  try {
    if (job.phase === "dial") {
      if (!phones[0] || !runs[0]) throw new Error("Recipient missing");
      const attemptId = await dial(survey, phones[0], token, job.turnTools ? runs[0] : undefined);
      await db.transaction(async (tx) => {
        const rows = await tx
          .update(calls)
          .set({ status: "submitted", attemptId })
          .where(and(eq(calls.id, job.id), eq(calls.status, "pending"), isNull(calls.finishedAt)))
          .returning({ id: calls.id });
        if (rows.length)
          await tx
            .update(jobs)
            .set({
              ...release,
              state: "submitted",
              providerAttemptId: attemptId,
              updatedAt: new Date(),
            })
            .where(owns(job, "sending"));
      });
    } else if (job.phase === "create" && campaign) {
      const start = localTime(job.start, job.timezone);
      const result = await client.create(
        {
          id: job.id,
          name: campaign.name,
          phones,
          consent: true,
          start: job.start,
          end: job.end,
          timezone: job.timezone,
          from: start.time,
          to: localTime(job.end, job.timezone).time,
          date: start.day,
        },
        token,
      );
      await db.transaction(async (tx) => {
        const rows = await tx
          .update(jobs)
          .set({
            ...release,
            state: "queued",
            phase: "upload",
            dueAt: new Date(),
            updatedAt: new Date(),
          })
          .where(owns(job, "sending"))
          .returning({ id: jobs.id });
        if (rows.length)
          await tx
            .update(campaigns)
            .set({ providerId: result.campaign_id, status: result.status })
            .where(eq(campaigns.id, job.id));
      });
    } else if (job.phase === "upload" && campaign?.providerId) {
      const group = await client.upload(campaign.providerId, survey, phones, runs, job.id);
      const status = campaign.status as Inspection["status"];
      await db.transaction((tx) =>
        saveImport(tx, job, { group, status, description: describe(status, group) }, true),
      );
    } else throw new Error("Campaign missing");
  } catch (e) {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(jobs).where(owns(job, "sending")).for("update");
      if (!row) return;
      if (e instanceof DispatchRejected)
        await stop(
          tx,
          row,
          "rejected",
          "Sarvam rejected the request. Review before sending again.",
        );
      else
        await stop(tx, row, "uncertain", "Delivery uncertain. Check Sarvam before sending again.");
    });
  }
  return true;
}
