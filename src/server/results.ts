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

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { missedCall } from "../retries";
import { surveyVersion } from "../shared";
import type { Database } from "./db";
import { clearRetry, recoverCohort, settleDispatch } from "./dispatch";
import { resultSchema, transcript } from "./sarvam";
import {
  callMedia,
  calls,
  campaigns,
  dispatchInvitations,
  dispatchJobs,
  resultsInbox,
  surveysTable,
} from "./schema";
import { classifyAnswers, loadTurnResult } from "./turns";
import { callingLanguage } from "./turns-values";

const id = z.string().min(1).max(256);
const vars = z.record(z.string(), z.unknown()).nullish();
const connectivity = z.enum(["connected", "busy", "no_answer", "failed"]);
const completion = z.enum(["completed", "partial", "failed"]);
const campaignResult = z.object({
  campaign_id: id,
  cohort_id: id,
  attempt_id: id,
  app_id: id.optional(),
  app_version: z.number().int().positive().optional(),
  interaction_id: z.string().max(512).nullish(),
  user_identifier: id.nullish(),
  metadata: z
    .object({
      token: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .nullish(),
  completion_status: completion,
  connectivity_status: connectivity.nullable(),
  language_name: z.string().nullish(),
  start_datetime: z.string().nullish(),
  end_datetime: z.string().nullish(),
  output_agent_variables: vars,
  final_agent_variables: vars,
  initial_agent_variables: vars,
  interaction_transcript: transcript,
});
function recognized(turns: z.infer<typeof transcript>) {
  return turns?.some(
    (turn) =>
      turn.role === "user" &&
      [turn.text, turn.original_text, turn.en_text].some((value) => value?.trim()),
  );
}
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

export function signedBody(
  bytes: Uint8Array,
  secret: string | undefined,
  stamp: string | undefined,
  signature: string | undefined,
  now = Date.now(),
) {
  if (
    !secret ||
    !stamp ||
    !signature ||
    !/^\d{10}$/.test(stamp) ||
    Math.abs(now / 1000 - Number(stamp)) > 300 ||
    !/^sha256=[0-9a-f]{64}$/.test(signature)
  )
    return false;
  const expected = createHmac("sha256", secret).update(`${stamp}.`).update(bytes).digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"));
}

type Event = {
  attempt: string;
  status: z.infer<typeof connectivity> | null;
  completion?: z.infer<typeof completion>;
  campaign?: string | null;
  cohort?: string | null;
  invitation?: string | null;
  interaction?: string | null;
  duration?: number | null;
  speech?: boolean;
  version?: number;
  app?: string;
  variables?: Record<string, unknown> | null;
  at?: Date;
  language?: string | null;
};
type Source =
  { kind: "analytics"; ownerId?: string } | { kind: "signed" } | { kind: "inline"; token: string };
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Row = typeof calls.$inferSelect;

async function match(tx: Tx, event: Event, src: Source) {
  const analytics = src.kind === "analytics";
  const claimed =
    event.invitation && z.uuid().safeParse(event.invitation).success ? event.invitation : undefined;
  if (event.campaign) {
    const [campaign] = await tx
      .select()
      .from(campaigns)
      .where(eq(campaigns.providerId, event.campaign));
    if (!campaign || !event.cohort || (campaign.cohortId && campaign.cohortId !== event.cohort))
      return;
    if (
      !analytics &&
      (campaign.signed
        ? src.kind !== "signed"
        : src.kind !== "inline" || campaign.callbackHash !== digest(src.token))
    )
      return;
    const [job] = await tx.select().from(dispatchJobs).where(eq(dispatchJobs.id, campaign.id));
    if (src.kind === "analytics" && src.ownerId && job && src.ownerId !== job.ownerId) return;
    if (job) {
      if (!claimed) return;
      const [match] = await tx
        .select({ id: dispatchInvitations.runId })
        .from(dispatchInvitations)
        .where(and(eq(dispatchInvitations.jobId, job.id), eq(dispatchInvitations.runId, claimed)));
      if (!match) return;
    }
    // A lost upload receipt can be repaired only by independent Analytics evidence
    // with a pre-registered recipient and the exact campaign ID.
    if (
      !campaign.cohortId &&
      analytics &&
      job &&
      claimed &&
      job.appId === event.app &&
      job.agentVersion === event.version
    ) {
      const [bound] = await tx
        .update(campaigns)
        .set({ cohortId: event.cohort })
        .where(and(eq(campaigns.id, campaign.id), isNull(campaigns.cohortId)))
        .returning();
      if (!bound) return;
      campaign.cohortId = event.cohort;
      await recoverCohort(tx, job.id);
    }
    return { campaign, job, runId: job ? claimed : undefined, surveyId: campaign.surveyId };
  }
  if (src.kind === "signed") return;
  const [row] = await tx
    .select()
    .from(calls)
    .where(
      and(
        isNull(calls.campaignId),
        eq(calls.mode, "phone"),
        src.kind === "inline"
          ? eq(calls.callbackHash, digest(src.token))
          : claimed
            ? eq(calls.runId, claimed)
            : eq(calls.attemptId, event.attempt),
      ),
    );
  if (
    !row ||
    (row.attemptId && event.attempt !== row.attemptId) ||
    (claimed && row.runId !== claimed)
  )
    return;
  const [job] = await tx.select().from(dispatchJobs).where(eq(dispatchJobs.id, row.id));
  return { row, job, runId: row.runId ?? undefined, surveyId: row.surveyId };
}

function supplied(answers: Row["answers"]) {
  return !!answers?.some((a) => a?.trim());
}
const published = (q: string | null) => q === "complete" || q === "partial";
const terminal = (q: string | null) => q === "withdrawn" || q === "declined";
function conflicts(prev: Row["answers"], next: Row["answers"]) {
  return !!prev?.some((v, i) => v && next?.[i] && next[i] !== v);
}

// Authenticate and reduce in one transaction. A later report can fill gaps but
// cannot make a withdrawal visible again or turn a connected call into a failure.
export async function ingestResult(db: Database, ev: Event, source: Source) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${ev.attempt}, 42))`);
    const target = await match(tx, ev, source);
    if (!target) return "unmatched";
    const { campaign, job, runId, surveyId } = target;
    if (job && (job.appId !== ev.app || job.agentVersion !== ev.version)) return "unmatched";
    const [original] = await tx.select().from(surveysTable).where(eq(surveysTable.id, surveyId));
    if (source.kind === "analytics" && source.ownerId && source.ownerId !== original?.ownerId)
      return "unmatched";
    if (!original || (job && job.ownerId !== original.ownerId)) return "unmatched";
    const survey = surveyVersion(original, campaign?.surveyLanguage ?? target.row?.surveyLanguage);
    if (!survey) return "unmatched";
    const fingerprint = digest(
      JSON.stringify([
        source.kind,
        ev.attempt,
        ev.campaign,
        ev.cohort,
        ev.invitation,
        ev.language,
        ev.status,
        ev.completion,
        ev.interaction,
        ev.duration,
        ev.speech,
        ev.variables,
      ]),
    );
    const wait = campaign && !campaign.cohortId;
    const [inserted] = await tx
      .insert(resultsInbox)
      .values({
        fingerprint,
        source: source.kind,
        attemptId: ev.attempt,
        campaignId: campaign?.id,
        cohortId: ev.cohort,
        disposition: wait ? "awaiting_cohort" : "applied",
      })
      .onConflictDoNothing()
      .returning({ id: resultsInbox.fingerprint });
    if (wait) return "early";
    if (!inserted) {
      const [deferred] = await tx
        .update(resultsInbox)
        .set({ disposition: "applied" })
        .where(
          and(
            eq(resultsInbox.fingerprint, fingerprint),
            eq(resultsInbox.disposition, "awaiting_cohort"),
          ),
        )
        .returning({ id: resultsInbox.fingerprint });
      if (!deferred) return "duplicate";
    }
    const flag = async (d: string) => {
      await tx
        .update(resultsInbox)
        .set({ disposition: d })
        .where(eq(resultsInbox.fingerprint, fingerprint));
      return d;
    };
    const turn =
      job?.turnTools && runId
        ? await loadTurnResult(tx, runId, ev.variables, ev.interaction ?? undefined)
        : undefined;
    if (job?.turnTools && !turn) return flag("unverified");
    const result =
      turn ??
      (job?.turnTools
        ? undefined
        : classifyAnswers(survey, ev.variables, job?.participationFieldId));
    const [old] = await tx
      .select()
      .from(calls)
      .where(campaign ? eq(calls.attemptId, ev.attempt) : eq(calls.id, target.row.id))
      .for("update");
    if (
      old &&
      (old.surveyId !== surveyId ||
        old.campaignId !== (campaign?.id ?? null) ||
        (old.attemptId && old.attemptId !== ev.attempt) ||
        (old.interactionId && ev.interaction && old.interactionId !== ev.interaction))
    )
      return flag("conflict");
    if (old && terminal(old.quality) && old.finishedAt) return flag("suppressed");
    if (old?.confirmedAt && !terminal(result?.quality ?? null)) return flag("stale");
    if (old?.status === "connected" && ev.status !== "connected") return flag("stale");
    if (!ev.status && old?.finishedAt) return flag("stale");
    const connected = ev.status === "connected";
    let quality: string = connected ? (result?.quality ?? "review") : "empty";
    let answers = connected && result ? result.answers : null;
    if (quality === "complete" && ev.completion === "partial") quality = "partial";
    if (ev.speech === false && published(quality)) quality = "review";
    if (
      connected &&
      (old?.quality === "review" || old?.userSpeech === false) &&
      published(quality)
    ) {
      const [priorConflict] = await tx
        .select({ key: resultsInbox.fingerprint })
        .from(resultsInbox)
        .where(
          and(eq(resultsInbox.attemptId, ev.attempt), eq(resultsInbox.disposition, "conflict")),
        )
        .limit(1);
      if (priorConflict || old.userSpeech === false) quality = "review";
    }
    if (
      old &&
      !terminal(quality) &&
      (published(old.quality) || (!old.quality && supplied(old.answers)))
    ) {
      if (!published(quality)) {
        if (quality !== "review" || (ev.speech !== false && !job?.turnTools)) return flag("stale");
        await flag("conflict");
      }
      if (quality === "review" || conflicts(old.answers, answers)) {
        quality = "review";
        await flag("conflict");
      } else if (
        (old.quality === "complete" && quality !== "complete") ||
        old.answers?.some((a, i) => a && !answers?.[i])
      )
        return flag("stale");
    }
    if (runId && published(quality)) {
      const [other] = await tx
        .select({ id: calls.id })
        .from(calls)
        .where(
          and(
            eq(calls.runId, runId),
            ne(calls.attemptId, ev.attempt),
            sql`${calls.quality} in ('complete','partial')`,
          ),
        )
        .limit(1);
      if (other) quality = "review";
    }
    if (old?.quality && terminal(old.quality)) quality = old.quality;
    if (!published(quality)) answers = connected ? survey.questions.map(() => null) : null;
    const finish = ev.at ?? new Date();
    const values = {
      status: ev.status ?? ("unknown" as const),
      attemptId: ev.attempt,
      confirmedAt: terminal(quality) ? null : old?.confirmedAt,
      interactionId: ev.interaction ?? old?.interactionId,
      runId,
      agentVersion: ev.version ?? old?.agentVersion,
      quality,
      completion: ev.completion ?? old?.completion,
      participation: result?.participation ?? old?.participation,
      surveyLanguage: survey.language,
      spokenLanguage: turn?.language ?? ev.language ?? old?.spokenLanguage,
      durationSeconds: ev.duration != null ? Math.round(ev.duration) : old?.durationSeconds,
      userSpeech: ev.speech ?? old?.userSpeech,
      answers,
      finishedAt: ev.status ? (old?.finishedAt ?? finish) : null,
      reconciledAt: source.kind === "analytics" ? new Date() : old?.reconciledAt,
    };
    if (old && terminal(quality)) await tx.delete(callMedia).where(eq(callMedia.callId, old.id));
    if (old) await tx.update(calls).set(values).where(eq(calls.id, old.id));
    else if (campaign)
      await tx.insert(calls).values({
        ...values,
        id: crypto.randomUUID(),
        surveyId,
        campaignId: campaign.id,
        mode: "phone",
        createdAt:
          values.durationSeconds && values.durationSeconds > 0 && values.durationSeconds <= 86400
            ? new Date(finish.getTime() - values.durationSeconds * 1000)
            : finish,
      });
    if (job && !campaign) await settleDispatch(tx, job.id, ev.attempt);
    if (job && runId && ev.status) {
      const retryAt = new Date(
        Math.max(
          job.end.getTime(),
          (values.finishedAt ?? finish).getTime() + job.retryMinutes * 60000,
        ),
      );
      const eligible =
        job.maxRetries > 0 && missedCall(values) && !terminal(result?.quality ?? null);
      await tx
        .update(dispatchInvitations)
        .set(eligible ? { retryAt } : clearRetry)
        .where(
          and(
            eq(dispatchInvitations.runId, runId),
            eligible
              ? and(
                  gt(dispatchInvitations.retryUntil, retryAt),
                  isNotNull(dispatchInvitations.encryptedPhone),
                  isNull(dispatchInvitations.retryAt),
                )
              : undefined,
          ),
        );
    }
    if (campaign)
      await tx
        .update(resultsInbox)
        .set({ disposition: "recovered" })
        .where(
          and(
            eq(resultsInbox.attemptId, ev.attempt),
            eq(resultsInbox.disposition, "awaiting_cohort"),
          ),
        );
    return "applied";
  });
}

export function resultRoutes(db: Database, env: NodeJS.ProcessEnv) {
  const api = new Hono();
  function reply(state: string) {
    if (state === "unmatched") return Response.json({ error: "Unknown attempt" }, { status: 403 });
    if (state === "early")
      return Response.json({ error: "Import receipt pending" }, { status: 503 });
    return Response.json({ ok: true });
  }
  api.post("/sarvam/result", async (c) => {
    const parsed = resultSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid result" }, 400);
    const p = parsed.data;
    return reply(
      await ingestResult(
        db,
        {
          attempt: p.attempt_id,
          status: p.status,
          app: p.app_id,
          version: p.app_version,
          interaction: p.interaction_id,
          duration: p.duration,
          variables: p.final_agent_variables,
          speech: recognized(p.interaction_transcript),
        },
        { kind: "inline", token: p.webhook_config.metadata.token },
      ),
    );
  });
  api.post("/sarvam/campaign", async (c) => {
    const body = new Uint8Array(await c.req.arrayBuffer());
    const sig = c.req.header("Sarvam-Signature");
    if (
      sig !== undefined &&
      !signedBody(body, env.SARVAM_CAMPAIGN_WEBHOOK_SECRET, c.req.header("Sarvam-Timestamp"), sig)
    )
      return c.json({ error: "Invalid signature" }, 403);
    const parsed = campaignResult.safeParse(await new Response(body).json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid result" }, 400);
    const p = parsed.data;
    const token = p.metadata?.token;
    if (!sig && !token) return c.json({ error: "Missing verification" }, 403);
    const end = Date.parse(p.end_datetime ?? "");
    const length = (end - Date.parse(p.start_datetime ?? "")) / 1000;
    return reply(
      await ingestResult(
        db,
        {
          attempt: p.attempt_id,
          status: p.connectivity_status,
          completion: p.completion_status,
          language: callingLanguage(p.language_name ?? ""),
          speech: recognized(p.interaction_transcript),
          campaign: p.campaign_id,
          cohort: p.cohort_id,
          invitation: p.user_identifier,
          interaction: p.interaction_id,
          app: p.app_id,
          version: p.app_version,
          variables: { ...p.final_agent_variables, ...p.output_agent_variables },
          duration: length >= 0 && length <= 86400 ? length : null,
          at: Number.isFinite(end) ? new Date(end) : undefined,
        },
        sig ? { kind: "signed" } : { kind: "inline", token: token ?? "" },
      ),
    );
  });
  return api;
}
