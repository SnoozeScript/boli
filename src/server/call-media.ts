// SPDX-License-Identifier: AGPL-3.0-or-later
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { CallDetails } from "../shared";
import type { Database } from "./db";
import { digest, openValue, sealValue } from "./dispatch-policy";
import { parseAnswerMap, settings } from "./sarvam";
import { callMedia, calls, dispatchJobs, surveysTable } from "./schema";

export const mediaEligible = and(
  eq(calls.mode, "phone"),
  eq(calls.status, "connected"),
  isNotNull(calls.interactionId),
  isNotNull(calls.attemptId),
  sql`${calls.quality} in ('complete','partial','review')`,
  sql`${calls.participation} is distinct from 'declined' and ${calls.participation} is distinct from 'withdrawn'`,
  sql`${calls.userSpeech} is distinct from false`,
);

export const mediaColumns = {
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

// Some analytics exports serialize a flat string map with single quotes.
// Parse that restricted format for review only. Never publish it as validated answers.
export function reviewAnswers(raw: unknown, count: number) {
  if (typeof raw === "string" && raw.length > 50000) return;
  const json = parseAnswerMap(typeof raw === "object" ? JSON.stringify(raw) : raw, count);
  if (json || typeof raw !== "string") return json;
  const pair = /\s*'(answer_(?:10|[1-9]))'\s*:\s*'((?:[^'\\]|\\['\\])*)'\s*([,}])/y;
  const values: Record<string, string> = {};
  const text = raw.trim();
  if (!text.startsWith("{")) return;
  pair.lastIndex = 1;
  for (let i = 0; i < count; i++) {
    const match = pair.exec(text);
    if (!match?.[1] || match[2] === undefined || Object.hasOwn(values, match[1])) return;
    values[match[1]] = match[2].replace(/\\(['\\])/g, "$1");
    if (match[3] === "}")
      return pair.lastIndex === text.length
        ? parseAnswerMap(JSON.stringify(values), count)
        : undefined;
  }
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
};
async function retrieve(
  target: Target,
  env: NodeJS.ProcessEnv,
  send: typeof fetch,
  stage: (name: string) => void,
) {
  const config = settings.parse(env);
  const { interaction, attemptId, version, finished } = target;
  if (
    !interaction ||
    !/^\d{8}\/[\w-]+$/.test(interaction) ||
    !attemptId ||
    !finished ||
    (target.app && target.app !== config.SARVAM_APP_ID)
  )
    throw Error("Connection mismatch");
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
  if (!result.items?.length) throw new MediaUnavailable("No matching attempt was found.");
  const item = attempt.parse(result.items[0]);
  if (
    item.attempt_id !== attemptId ||
    item.interaction_id !== interaction ||
    (version && item.app_version !== version)
  )
    throw Error("Attempt mismatch");
  // The validated interaction ID contains two path segments.
  const id = interaction;
  stage("load the transcript");
  const { messages } = z
    .object({ interaction_id: z.literal(interaction), messages: z.array(message).min(1).max(2000) })
    .parse(await json(`transcripts/${id}`));
  stage("load the WAV recording (24 MB maximum)");
  const audio = await get(`recordings/${id}`, 24 * 1024 * 1024);
  if (
    audio.length <= 44 ||
    audio.toString("ascii", 0, 4) !== "RIFF" ||
    audio.toString("ascii", 8, 12) !== "WAVE"
  )
    throw Error("Invalid audio");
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
  return { audio, details };
}

export function mediaRoutes(
  db: Database,
  secret: string | undefined,
  environment: (uid: string) => Promise<NodeJS.ProcessEnv | undefined>,
  send: typeof fetch = fetch,
) {
  const api = new Hono<{ Variables: { userId: string } }>();
  const access = (uid: string, id: string) =>
    and(eq(calls.id, id), eq(surveysTable.ownerId, uid), mediaEligible);
  const key = (uid: string, id: string) => {
    if (!secret || secret.trim().length < 32) throw Error("Storage unavailable");
    return digest(secret.trim(), "call-media-v1", [uid, id]);
  };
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
    if (!row) return c.json({ error: "This call is no longer available." }, 404);
    const value = openValue(key(uid, id), id + part, row.value);
    if (part === "details") return c.json(JSON.parse(value));
    return c.body(Buffer.from(value, "base64"), 200, {
      "Content-Type": "audio/wav",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
  });
  api.post("/calls/:id/media", async (c) => {
    const uid = c.get("userId"),
      id = c.req.param("id");
    if (!z.uuid().safeParse(id).success) return c.json({ error: "Invalid call ID." }, 400);
    const [row] = await db
      .select({
        interaction: calls.interactionId,
        attemptId: calls.attemptId,
        version: calls.agentVersion,
        finished: calls.finishedAt,
        count: sql<number>`cardinality(${surveysTable.questions})`,
        app: dispatchJobs.appId,
        saved: callMedia.callId,
      })
      .from(calls)
      .innerJoin(surveysTable, eq(surveysTable.id, calls.surveyId))
      .leftJoin(dispatchJobs, eq(dispatchJobs.id, sql`coalesce(${calls.campaignId},${calls.id})`))
      .leftJoin(callMedia, eq(callMedia.callId, calls.id))
      .where(access(uid, id));
    if (!row) return c.json({ error: "This call is no longer available." }, 404);
    if (row.saved) return c.json({ ok: true });
    let action = "verify the original agent";
    try {
      const storageKey = key(uid, id);
      const env = await environment(uid);
      if (!env)
        return c.json({ error: "Reconnect the original Sarvam agent to save this call." }, 409);
      const { details, audio } = await retrieve(row, env, send, (name) => {
        action = name;
      });
      action = "save the encrypted call";
      const encrypted = {
        callId: id,
        details: sealValue(storageKey, `${id}details`, JSON.stringify(details)),
        audio: sealValue(storageKey, `${id}audio`, audio.toString("base64")),
      };
      return await db.transaction(async (tx) => {
        const [stillEligible] = await tx
          .select({ interaction: calls.interactionId })
          .from(calls)
          .innerJoin(surveysTable, eq(surveysTable.id, calls.surveyId))
          .where(access(uid, id))
          .for("update", { of: calls });
        if (stillEligible?.interaction !== row.interaction) return c.notFound();
        await tx.insert(callMedia).values(encrypted).onConflictDoNothing();
        return c.json({ ok: true });
      });
    } catch (err) {
      const reason =
        err instanceof MediaUnavailable
          ? err.message
          : err instanceof z.ZodError
            ? "Unexpected response format."
            : "Check availability and retry.";
      return c.json({ error: `Could not ${action}. ${reason}` }, 422);
    }
  });
  return api;
}
