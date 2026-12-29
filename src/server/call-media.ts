// SPDX-License-Identifier: AGPL-3.0-or-later
import { and, eq, gt, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { automatic, type Field } from "../builder";
import type { CallDetails } from "../shared";
import type { Database } from "./db";
import { digest, openValue, sealValue } from "./dispatch-policy";
import { parseAnswerMap, settings } from "./sarvam";
import { callMedia, calls, dispatchJobs, surveysTable } from "./schema";
import { callingLanguage } from "./turns-values";

export const mediaEligible = and(
  eq(calls.mode, "phone"),

  isNotNull(calls.interactionId),
  isNotNull(calls.attemptId),
  sql`coalesce(${calls.quality},'') not in ('withdrawn','declined')`,
  sql`${calls.participation} is distinct from 'declined' and ${calls.participation} is distinct from 'withdrawn'`,
);

export const mediaColumns = {
  confirmedAt: calls.confirmedAt,
  capturedCount: sql<
    number | null
  >`(select ${callMedia.capturedCount} from ${callMedia} where ${callMedia.callId} = ${calls.id})`,
  mediaError: calls.mediaError,
  mediaComplete: calls.mediaComplete,
  mediaAvailable: sql<boolean>`coalesce(${mediaEligible},false)`,
  mediaSaved: sql<boolean>`exists(select 1 from ${callMedia} where ${callMedia.callId} = ${calls.id})`,
};
const message = z.object({
  role: z.enum(["assistant", "agent", "user"]),
  content: z.string().max(20000),
  language_name: z.string().max(60).nullish(),
});
const attempt = z.object({
  attempt_id: z.string(),
  interaction_id: z.string().nullish(),
  app_version: z.number(),
  channel_direction: z.literal("outbound"),
  channel_type: z.literal("v2v"),
  is_debug_call: z.union([z.literal(0), z.literal(false)]),
  language_name: z.string().max(60).nullish(),
  ended_by: z.string().max(64).nullish(),
  average_agent_response_time_in_seconds: z.number().nullish(),
  average_user_response_time_in_seconds: z.number().nullish(),
  agent_variables: z.record(z.string(), z.unknown()).nullish(),
});

export function reviewAnswers(value: unknown, count: number) {
  return parseAnswerMap(value, count);
}

class MediaUnavailable extends Error {}
async function bounded(response: Response, max: number) {
  if (!response.ok) throw new MediaUnavailable(`Sarvam returned HTTP ${response.status}.`);
  if (!response.body || Number(response.headers.get("content-length")) > max)
    throw Error("Media unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, length);
    length += value.length;
    if (length > max) {
      await reader.cancel();
      throw Error("Media too large");
    }
    chunks.push(value);
  }
}

type Target = {
  interaction: string | null;
  attemptId: string | null;
  version: number | null;
  finished: Date | null;
  app: string | null;
  count: number;
  duration: number | null;
};
async function retrieve(
  target: Target,
  env: NodeJS.ProcessEnv,
  send: typeof fetch,
  stage: (name: string) => void,
) {
  const config = settings.parse(env);
  const { interaction, attemptId, version, finished } = target;
  if (!attemptId || !finished) throw new MediaUnavailable("Missing attempt information.");
  if (target.app && target.app !== config.SARVAM_APP_ID)
    throw new MediaUnavailable("Original agent disconnected.");
  const base =
    "https://apps.sarvam.ai/api/analytics/v1/" +
    [config.SARVAM_ORG_ID, config.SARVAM_WORKSPACE_ID, config.SARVAM_APP_ID]
      .map(encodeURIComponent)
      .join("/");
  const get = (path: string, max = 2 * 1024 * 1024) =>
    send(`${base}/${path}`, {
      headers: { "X-API-Key": config.SARVAM_API_KEY },
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    }).then((r) => bounded(r, max));
  const json = async (path: string) => JSON.parse((await get(path)).toString("utf8"));
  const query = new URLSearchParams({
    start_datetime: new Date(finished.getTime() - 86400000).toISOString().replace("Z", "+00:00"),
    end_datetime: new Date(finished.getTime() + 60000).toISOString().replace("Z", "+00:00"),
    filter_conditions: JSON.stringify([
      { field: "attempt_id", operator: "equals", value: attemptId },
    ]),
    limit: "1",
  });
  stage("match the Sarvam call");
  const result = await json(`attempts?${query}`);
  let candidate = result.items?.[0];
  if (!candidate) {
    // Some completed campaigns are visible in the outbound list while an
    // attempt_id filter returns an empty page. Time only narrows the search.
    // Never substitute a nearby call, even if it has the same duration.
    const start = finished.getTime() - ((target.duration ?? 0) + 600) * 1000;
    query.set("start_datetime", new Date(start).toISOString().replace("Z", "+00:00"));
    query.set(
      "end_datetime",
      new Date(finished.getTime() + 300000).toISOString().replace("Z", "+00:00"),
    );
    query.set(
      "filter_conditions",
      JSON.stringify([{ field: "channel_direction", operator: "equals", value: "outbound" }]),
    );
    query.set("limit", "100");
    const deadline = Date.now() + 30000;
    for (let offset = 0; offset < 1000 && Date.now() < deadline; ) {
      query.set("offset", String(offset));
      const page = await json(`attempts?${query}`);
      if (!Array.isArray(page.items) || !page.items.length) break;
      candidate = page.items.find(
        (entry: unknown) =>
          entry &&
          typeof entry === "object" &&
          "attempt_id" in entry &&
          entry.attempt_id === attemptId,
      );
      if (candidate) break;
      offset += page.items.length;
      if (!Number.isInteger(page.total) || offset >= page.total) break;
    }
  }
  if (!candidate) throw new MediaUnavailable("No matching attempt was found.");
  const item = attempt.parse(candidate);
  if (
    item.attempt_id !== attemptId ||
    item.interaction_id !== interaction ||
    (version && item.app_version !== version)
  )
    throw Error("Attempt mismatch");
  // Match both provider IDs before fetching either artifact.
  if (
    !interaction ||
    !/^\d{8}\/.+/.test(interaction) ||
    interaction.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new MediaUnavailable("Unknown interaction format.");
  const id = interaction.split("/").map(encodeURIComponent).join("/");
  const problems: string[] = [];
  const unavailable = (name: string, err: unknown) =>
    problems.push(
      name +
        (err instanceof MediaUnavailable
          ? ` · ${err.message}`
          : err instanceof z.ZodError
            ? " · Unexpected format"
            : " · Unavailable"),
    );
  let messages: CallDetails["messages"] = [];
  try {
    const data = z
      .object({ interaction_id: z.literal(interaction), messages: z.array(z.unknown()).max(2000) })
      .parse(await json(`transcripts/${id}`));
    messages = data.messages.flatMap((raw) => {
      const parsed = message.safeParse(raw);
      return parsed.success && parsed.data.content.trim() ? [parsed.data] : [];
    });
    if (!messages.length) problems.push("Transcript pending");
  } catch (err) {
    unavailable("Transcript", err);
  }
  let audio: Buffer | undefined;
  try {
    const wav = await get(`recordings/${id}`, 24 * 1024 * 1024);
    if (
      wav.length <= 44 ||
      wav.toString("ascii", 0, 4) !== "RIFF" ||
      wav.toString("ascii", 8, 12) !== "WAVE"
    )
      throw new MediaUnavailable("Expected a WAV recording.");
    audio = wav;
  } catch (err) {
    unavailable("Audio", err);
  }
  const answers = reviewAnswers(item.agent_variables?.survey_answers, target.count);
  const details: CallDetails = {
    messages,
    language: item.language_name,
    version: item.app_version,
    endedBy: item.ended_by,
    agentDelay: item.average_agent_response_time_in_seconds,
    callerDelay: item.average_user_response_time_in_seconds,
    answers: Array.from({ length: target.count }, (_, i) => answers?.[`answer_${i + 1}`] ?? null),
  };
  return { audio, details, problems };
}

const access = (uid: string, id: string) =>
  and(eq(calls.id, id), eq(surveysTable.ownerId, uid), mediaEligible);
function key(secret: string | undefined, uid: string, id: string) {
  if (!secret || secret.trim().length < 32) throw Error("Storage unavailable");
  return digest(secret.trim(), "call-media-v1", [uid, id]);
}
function countCaptured(
  details: CallDetails,
  fields: Field[] | null,
  participationId: string | null,
) {
  return details.answers.filter((a, i) => {
    const f = fields?.[i];
    return (
      a?.trim() &&
      a.trim() !== "[]" &&
      (!f ||
        (!automatic(f.kind) && f.kind !== "note" && !f.participation && f.id !== participationId))
    );
  }).length;
}
// The greeting can use the survey default before the caller selects a language.
// Use the last explicit agent switch, ignoring short caller replies and unknown tags.
export function mediaLanguage(details: CallDetails) {
  const agents = details.messages.filter((m) => m.role !== "user" && m.language_name);
  const first = callingLanguage(agents[0]?.language_name ?? "");
  const last = callingLanguage(
    agents.findLast((m) => callingLanguage(m.language_name ?? ""))?.language_name ?? "",
  );
  if (first && last && first !== last) return last;
  return callingLanguage(details.language ?? "") ?? last;
}

// Walk saved recordings once per worker startup. A cursor lets us pass rows
// without usable language metadata without requesting new provider data.
export function languageBackfill(db: Database, secret: string | undefined) {
  let cursor: string | null | undefined;
  return async () => {
    if (!secret || cursor === null) return;
    const rows = await db
      .select({ id: calls.id, uid: surveysTable.ownerId, details: callMedia.details })
      .from(callMedia)
      .innerJoin(calls, eq(calls.id, callMedia.callId))
      .innerJoin(surveysTable, eq(surveysTable.id, calls.surveyId))
      .where(
        and(mediaEligible, isNull(calls.spokenLanguage), cursor ? gt(calls.id, cursor) : undefined),
      )
      .orderBy(calls.id)
      .limit(25);
    for (const row of rows) {
      cursor = row.id;
      if (!row.uid) continue;
      const language = mediaLanguage(
        JSON.parse(openValue(key(secret, row.uid, row.id), `${row.id}details`, row.details)),
      );
      if (language)
        await db
          .update(calls)
          .set({ spokenLanguage: language })
          .where(and(eq(calls.id, row.id), isNull(calls.spokenLanguage), mediaEligible));
    }
    if (rows.length < 25) cursor = null;
  };
}
// Existing recordings can be counted locally without requesting them from Sarvam again.
export async function indexCaptured(db: Database, secret: string | undefined) {
  if (!secret) return;
  const rows = await db
    .select({
      id: calls.id,
      uid: surveysTable.ownerId,
      fields: surveysTable.fields,
      participation: dispatchJobs.participationFieldId,
      details: callMedia.details,
    })
    .from(callMedia)
    .innerJoin(calls, eq(calls.id, callMedia.callId))
    .innerJoin(surveysTable, eq(surveysTable.id, calls.surveyId))
    .leftJoin(dispatchJobs, eq(dispatchJobs.id, sql`coalesce(${calls.campaignId},${calls.id})`))
    .where(and(isNull(callMedia.capturedCount), mediaEligible))
    .limit(25);
  for (const row of rows) {
    if (!row.uid) continue;
    const details = JSON.parse(
      openValue(key(secret, row.uid, row.id), `${row.id}details`, row.details),
    );
    await db
      .update(callMedia)
      .set({ capturedCount: countCaptured(details, row.fields, row.participation) })
      .where(and(eq(callMedia.callId, row.id), isNull(callMedia.capturedCount)));
  }
}
export function mediaRoutes(db: Database, secret: string | undefined) {
  const api = new Hono<{ Variables: { userId: string } }>();
  api.get("/calls/:id/media/:part", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const uid = c.get("userId"),
      id = c.req.param("id"),
      part = c.req.param("part");
    if (!z.uuid().safeParse(id).success || !["audio", "details"].includes(part))
      return c.notFound();
    const [row] = await db
      .select({ value: part === "audio" ? callMedia.audio : callMedia.details })
      .from(calls)
      .innerJoin(surveysTable, eq(surveysTable.id, calls.surveyId))
      .innerJoin(callMedia, eq(callMedia.callId, calls.id))
      .where(access(uid, id));
    if (!row?.value) return c.json({ error: "This call is no longer available." }, 404);
    const value = openValue(key(secret, uid, id), id + part, row.value);
    if (part === "details") return c.json(JSON.parse(value));
    return c.body(Buffer.from(value, "base64"), 200, {
      "Content-Type": "audio/wav",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
  });
  return api;
}

// Claim one due call. A crashed worker releases its claim after three minutes.
export async function syncCallMedia(
  db: Database,
  secret: string | undefined,
  environment: (uid: string) => Promise<NodeJS.ProcessEnv | undefined>,
  send: typeof fetch = fetch,
  now = new Date(),
) {
  if (!secret) return false;
  const row = await db.transaction(async (tx) => {
    const [next] = await tx
      .select({
        id: calls.id,
        uid: surveysTable.ownerId,
        fields: surveysTable.fields,
        participation: dispatchJobs.participationFieldId,
        interaction: calls.interactionId,
        attemptId: calls.attemptId,
        version: calls.agentVersion,
        finished: calls.finishedAt,
        duration: calls.durationSeconds,
        count: sql<number>`cardinality(${surveysTable.questions})`,
        app: dispatchJobs.appId,
      })
      .from(calls)
      .innerJoin(surveysTable, eq(surveysTable.id, calls.surveyId))
      .leftJoin(dispatchJobs, eq(dispatchJobs.id, sql`coalesce(${calls.campaignId},${calls.id})`))
      .where(
        and(
          mediaEligible,
          isNotNull(surveysTable.ownerId),
          isNotNull(calls.finishedAt),
          eq(calls.mediaComplete, false),
          or(isNull(calls.mediaNextAt), lte(calls.mediaNextAt, now)),
        ),
      )
      .orderBy(sql`${calls.mediaNextAt} asc nulls first`, calls.createdAt)
      .limit(1)
      .for("update", { of: calls, skipLocked: true });
    if (next)
      await tx
        .update(calls)
        .set({ mediaNextAt: new Date(now.getTime() + 180000) })
        .where(eq(calls.id, next.id));
    return next;
  });
  if (!row?.uid) return false;
  const { uid, id } = row;
  const retry = new Date(
    now.getTime() + (now.getTime() - (row.finished?.getTime() ?? 0) < 86400000 ? 300000 : 86400000),
  );
  let action = "connect to the original agent";
  try {
    const storageKey = key(secret, uid, id);
    const env = await environment(uid);
    if (!env) throw new MediaUnavailable("Voice account disconnected.");
    const { audio, details, problems } = await retrieve(row, env, send, (name) => {
      action = name;
    });
    action = "store call details";
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({
          interaction: calls.interactionId,
          attemptId: calls.attemptId,
          language: calls.spokenLanguage,
        })
        .from(calls)
        .innerJoin(surveysTable, eq(surveysTable.id, calls.surveyId))
        .where(and(access(uid, id), eq(calls.mediaComplete, false)))
        .for("update", { of: calls });
      if (
        !current ||
        current.interaction !== row.interaction ||
        current.attemptId !== row.attemptId
      )
        return;
      const [previous] = await tx
        .select({ details: callMedia.details, hasAudio: sql<boolean>`${callMedia.audio} <> ''` })
        .from(callMedia)
        .where(eq(callMedia.callId, id));
      if (previous) {
        const saved: CallDetails = JSON.parse(
          openValue(storageKey, `${id}details`, previous.details),
        );
        if (!details.messages.length) details.messages = saved.messages;
        if (!details.answers.some((a) => a?.trim())) details.answers = saved.answers;
        details.language ??= saved.language;
      }
      const complete = !!(audio || previous?.hasAudio) && !!details.messages.length;
      const capturedCount = countCaptured(details, row.fields, row.participation);
      const sealed = sealValue(storageKey, `${id}details`, JSON.stringify(details));
      const recording = audio ? sealValue(storageKey, `${id}audio`, audio.toString("base64")) : "";
      await tx
        .insert(callMedia)
        .values({ callId: id, details: sealed, audio: recording, capturedCount })
        .onConflictDoUpdate({
          target: callMedia.callId,
          set: { capturedCount, details: sealed, ...(recording ? { audio: recording } : {}) },
        });
      await tx
        .update(calls)
        .set({
          spokenLanguage: current.language ?? mediaLanguage(details),
          mediaComplete: complete,
          mediaNextAt: complete ? null : retry,
          mediaError: complete ? null : problems.join(" · "),
        })
        .where(eq(calls.id, id));
    });
  } catch (err) {
    const reason =
      err instanceof MediaUnavailable
        ? err.message
        : err instanceof z.ZodError
          ? "Unexpected response format."
          : "Retry scheduled.";
    await db
      .update(calls)
      .set({ mediaNextAt: retry, mediaError: `Could not ${action}. ${reason}` })
      .where(and(eq(calls.id, id), mediaEligible, eq(calls.mediaComplete, false)));
  }
  return true;
}
