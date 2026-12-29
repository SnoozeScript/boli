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

import { createHash, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { discussion, proposalRequest } from "../assistant";
import { chatTarget } from "../assistant-history";
import { formSchema, phoneCompatible, toDraft, toForm } from "../builder";
import { assignedModel, assistantModel } from "../model-tasks";
import { hasCalling, languages, surveyVersion } from "../shared";
import type { assistant } from "./assistant";
import { assistantTurn } from "./assistant-actions";
import { assistantContext } from "./assistant-context";
import {
  type ChatRun,
  proposalHistory,
  resumeThread,
  threadRequest,
  threadRoutes,
} from "./assistant-threads";
import { series, withAttempts } from "./attempt-history";
import type { Auth } from "./auth";
import { mediaColumns, mediaRoutes } from "./call-media";
import { campaignClient, campaignRoutes } from "./campaigns";
import type { Database } from "./db";
import { demoRoutes } from "./demo";
import {
  clearRetry,
  type DispatchConfig,
  dispatchConfig,
  dispatchRoutes,
  queueDirect,
  retryFields,
  suppressRun,
} from "./dispatch";
import { modelConfig, modelId } from "./model-config";
import { modelResponse } from "./model-response";
import { rehearsalRoutes } from "./rehearsal";
import { responseRoutes } from "./responses";
import { resultRoutes } from "./results";
import { type Dial, phone, sarvam } from "./sarvam";
import {
  callMedia,
  calls,
  campaigns,
  dispatchInvitations,
  dispatchJobs,
  surveysTable as table,
  turnSessions,
} from "./schema";
import { activeSurvey, hasPendingCalls, lockActiveSurvey } from "./survey-access";
import { sameStructure } from "./translate";
import { savedQuestion } from "./turn-translation";
import { turnRoutes } from "./turns";
import { voiceProfilesFor } from "./voice-profile";

const legacy = z.object({
  fields: z.null().optional(),
  title: z.string().trim().min(1).max(100),
  language: z.enum(languages),
  questions: z.array(z.string().trim().min(1).max(400)).min(1).max(10),
});
const draft = z.union([legacy, formSchema.transform(toDraft)]);
const additions = z.object({
  translations: z
    .array(formSchema)
    .min(1)
    .max(languages.length - 1),
});
const renameSurvey = additions
  .partial()
  .extend({
    title: legacy.shape.title,
    previousTitle: z.string().min(1).max(100),
    language: z.enum(languages),
  })
  .strict();
const invalidTranslation = {
  error: "The translation could not be validated. Your survey is unchanged.",
};
const start = z.object({
  ...retryFields,
  retryOf: z.uuid().optional(),
  language: z.enum(languages).optional(),
  mode: z.literal("phone"),
  id: z.uuid(),
  phone,
  agentBinding: z.string().optional(),
  participationFieldId: z.string().optional(),
  consent: z.literal(true),
});
function digest(text: string) {
  return createHash("sha256").update(text).digest();
}

export function surveys(
  db: Database,
  auth: Auth,
  origin: string,
  dial?: Dial,
  operator?: string,
  ai?: ReturnType<typeof assistant>,
  client?: ReturnType<typeof campaignClient>,
  dispatch?: DispatchConfig,
  profiles = voiceProfilesFor(db, process.env, operator),
) {
  const api = new Hono<{ Variables: { userId: string } }>();
  api.on(["POST", "GET"], "/auth/*", (c) => auth.handler(c.req.raw));
  api.use("/workspace/*", async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "Sign in to continue" }, 401);
    if (c.req.method !== "GET" && c.req.header("Origin") !== origin)
      return c.json({ error: "Invalid origin" }, 403);
    c.set("userId", session.user.id);
    await next();
  });
  api.route("/workspace/voice", profiles.routes);
  const calling = async (uid: string) => {
    if (uid === operator)
      return { dial, client, dispatch, callPause: dial ? undefined : "managed" };
    const env = await profiles.environment(uid);
    if (!env) return {};
    // An inactive personal route still has a verified agent. Keep its caller
    // details and binding out of previews, and identify who can enable calls.
    if (env.LIVE_CALLS !== "true")
      return { callPause: profiles.canDial() ? "account" : "deployment" };
    return { dial: sarvam(env), client: campaignClient(env), dispatch: dispatchConfig(env) };
  };
  api.route("/", campaignRoutes(db, calling));
  api.route(
    "/",
    dispatchRoutes(db, async (uid) => (await calling(uid)).dispatch),
  );
  api.route("/", resultRoutes(db, process.env));
  api.route(
    "/workspace/rehearsal",
    rehearsalRoutes(db, operator, process.env, origin, { personal: profiles.environment }),
  );
  const models = modelConfig(db, process.env.BETTER_AUTH_SECRET ?? "", ai);
  api.route(
    "/",
    turnRoutes(
      db,
      process.env.SARVAM_TOOL_SECRET,
      async (tx, runId, optOut, participation) => {
        if (optOut) await suppressRun(tx, runId);
        const removed = await tx
          .update(calls)
          .set({ quality: participation, participation, answers: null, confirmedAt: null })
          .where(eq(calls.runId, runId))
          .returning({ id: calls.id });
        for (const row of removed) await tx.delete(callMedia).where(eq(callMedia.callId, row.id));
      },
      async (surveyId, decision) => {
        if (!operator) return;
        const [owned] = await db.select().from(table).where(activeSurvey(operator, surveyId));
        if (!owned) return;
        const prompt = savedQuestion(owned, decision);
        if (prompt) return prompt;
        return (await models.speech(operator)) ?? (ai?.enabled(operator) ? ai.speech : undefined);
      },
    ),
  );
  api.route("/workspace", responseRoutes(db));
  api.route("/workspace/models", models.routes);
  api.route("/workspace/threads", threadRoutes(db));
  api.route("/workspace/demo", demoRoutes(ai, models.speech, models.analysis));
  api.route("/workspace", mediaRoutes(db, process.env.SARVAM_DISPATCH_KEY));
  const summary = {
    series,
    ...mediaColumns,
    reason: dispatchJobs.reason,
    id: calls.id,
    surveyId: calls.surveyId,
    surveyLanguage: calls.surveyLanguage,
    mode: calls.mode,
    campaignId: calls.campaignId,
    status: calls.status,
    answers: calls.answers,
    createdAt: calls.createdAt,
    finishedAt: calls.finishedAt,
    quality: calls.quality,
    participation: calls.participation,
    spokenLanguage: calls.spokenLanguage,
    agentVersion: calls.agentVersion,
    completion: calls.completion,
    durationSeconds: calls.durationSeconds,
    userSpeech: calls.userSpeech,
    reconciledAt: calls.reconciledAt,
  };
  api.get("/workspace/calls/:id", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "Invalid call." }, 400);
    const [row] = await db
      .select(summary)
      .from(calls)
      .leftJoin(dispatchInvitations, eq(dispatchInvitations.runId, calls.runId))
      .innerJoin(table, eq(table.id, calls.surveyId))
      .leftJoin(dispatchJobs, eq(dispatchJobs.id, calls.id))
      .where(
        and(eq(table.ownerId, c.get("userId")), eq(calls.mode, "phone"), eq(calls.id, id.data)),
      );
    return row
      ? c.json((await withAttempts(db, c.get("userId"), [row]))[0])
      : c.json({ error: "Call not found." }, 404);
  });
  api.get("/workspace/data", async (c) => {
    const id = c.get("userId");
    const { dial, client, dispatch, callPause } = await calling(id);
    const owner = eq(table.ownerId, id);
    const directory = await models.directory(id);
    const profiles = directory.available ? directory.models : [];
    const draftModel = assistantModel(profiles, "draft");
    const analysisModel = (task: "report" | "turn") => {
      const profile = assignedModel(profiles, task);
      return (
        profile && { id: profile.id, model: profile.model, host: new URL(profile.baseUrl).host }
      );
    };
    const report = analysisModel("report");
    const turn = analysisModel("turn");
    const all = await db.select().from(table).where(owner).orderBy(desc(table.createdAt));
    const deletedSurveys = all.filter((s) => s.deletedAt);
    const history = await db
      .select(summary)
      .from(calls)
      .leftJoin(dispatchInvitations, eq(dispatchInvitations.runId, calls.runId))
      .innerJoin(table, eq(table.id, calls.surveyId))
      .leftJoin(dispatchJobs, eq(dispatchJobs.id, calls.id))
      .where(and(owner, eq(calls.mode, "phone")))
      .orderBy(desc(calls.createdAt))
      .limit(100);
    return c.json({
      surveys: all.filter((s) => !s.deletedAt),
      deletedSurveys: deletedSurveys.length ? deletedSurveys : undefined,
      calls: await withAttempts(db, id, history),
      analysis: report || turn ? { report, turn } : undefined,
      assistant: profiles.some((profile) => profile.speech)
        ? "Sarvam"
        : ai?.enabled(id)
          ? ai.provider
          : undefined,
      draftModel,
      draftDefault:
        !draftModel && ai?.enabled(id) ? `${ai.defaultName} · ${ai.provider}` : undefined,
      liveAgent: dispatch ? client?.agent : undefined,
      callPause,
      live: !!dial,
    });
  });
  const chatRequests = new Map<string, number[]>();
  api.post("/workspace/assist/:action?", async (c) => {
    const id = c.get("userId");
    const body = await c.req
      .json<{
        modelId?: string;
        selectedProfile?: string;
        page?: string;
        mode?: string;
        taskModel?: string;
        thread?: unknown;
        view?: unknown;
        includeAnswers?: boolean;
        document?: string;
      }>()
      .catch(() => null);
    const chosen = z.uuid().optional().safeParse(body?.selectedProfile);
    if (!chosen.success) return c.json({ error: "Invalid assistant selection." }, 400);
    const action = c.req.param("action");
    const task = action === "chat" ? (body?.mode === "chat" ? "chat" : "auto") : "draft";
    const custom = chosen.data
      ? { id: chosen.data, model: undefined }
      : await models.active(id, task);
    if (!custom && !ai?.enabled(id))
      return c.json({ error: "Choose an assistant model in AI models." }, 403);
    if (
      custom?.id !== body?.modelId ||
      (!chosen.data && body?.taskModel !== undefined && custom?.model !== body.taskModel)
    )
      return c.json(
        { error: "Your selected model changed. Refresh before sending your survey." },
        409,
      );
    const ref = threadRequest.optional().safeParse(body?.thread);
    if (!ref.success) return c.json({ error: "Invalid chat reference." }, 400);
    const conflict = {
      error: "This chat or its model changed. Reopen it from Chat history or start a new chat.",
    };
    let run: ChatRun | undefined;
    const effort = ref.data?.effort;
    if (ref.data) {
      let override: string | undefined;
      if (ref.data.target.override) {
        const selected = modelId.safeParse(body?.taskModel);
        if (!chosen.data || !selected.success) return c.json(conflict, 409);
        override = selected.data;
      }
      const target = chatTarget(await models.directory(id), task, chosen.data, override);
      if (
        !target ||
        target.profile !== (custom?.id ?? null) ||
        (target.profile && target.model !== body?.taskModel)
      )
        return c.json(conflict, 409);
      run = await resumeThread(
        db,
        id,
        ref.data,
        task,
        target,
        chosen.data ?? null,
        body?.document
          ? "document"
          : action === "chat" && body?.includeAnswers === true
            ? "answers"
            : undefined,
      );
      if (!run) return c.json(conflict, 409);
    }
    if (action === "chat") {
      const input = discussion.safeParse(body);
      if (!input.success)
        return c.json({ error: "Check the conversation and current questions." }, 400);
      const latest = input.data.messages.at(-1);
      if (latest?.role !== "user") return c.json({ error: "Enter a message." }, 400);
      // Persistent history is server-owned. Only the latest request comes from the browser.
      if (run) input.data.messages = [...run.history, latest];
      const now = Date.now();
      const recent = (chatRequests.get(id) ?? []).filter((t) => t > now - 60000);
      if (recent.length >= 8)
        return c.json({ error: "Chat limit reached. Try again in a minute." }, 429);
      chatRequests.set(id, [...recent, now]);
      return modelResponse(c, async (signal, report) => {
        try {
          const context = await assistantContext(db, id, input.data, body?.page);
          if (!context)
            return Response.json(
              { error: "The current page or survey is unavailable. Refresh and try again." },
              { status: 400 },
            );
          const { messages, builder, scope } = context;
          const turn = assistantTurn(
            db,
            id,
            input.data,
            builder,
            scope,
            report && ((tool) => report({ tool })),
          );
          const content = custom
            ? await models.chat(
                id,
                custom.id,
                messages,
                signal,
                !!chosen.data,
                turn,
                body?.taskModel,
                ref.data,
              )
            : await ai?.chat(messages, signal, turn, effort);
          if (!content) throw new Error("No reply");
          const reply = {
            content,
            choices: turn.clarification?.choices,
            proposal: turn.proposal,
            activity: turn.activity.length ? turn.activity : undefined,
          };
          if (!run) return Response.json(reply);
          if (signal.aborted) return new Response(null, { status: 499 });
          const thread = await run.save(context.location, {
            prompt: latest.content,
            content,
            choices: reply.choices,
            activity: reply.activity,
            ...(turn.proposal && proposalHistory(turn.proposal.draft, turn.proposal.source)),
          });
          return thread
            ? Response.json({ ...reply, thread })
            : Response.json(conflict, { status: 409 });
        } catch {
          return Response.json(
            { error: "Could not get a reply. Check the connection in AI models." },
            { status: 502 },
          );
        }
      });
    }
    if (action) return c.notFound();
    const input = proposalRequest.safeParse(body);
    if (!input.success) return c.json({ error: "Check the request and current questions." }, 400);
    return modelResponse(c, async (signal) => {
      try {
        const context =
          run &&
          discussion.safeParse({
            current: input.data.current,
            view: body?.view,
            document: input.data.document,
            messages: [{ role: "user", content: input.data.prompt }],
          });
        const resolved = context?.success
          ? await assistantContext(db, id, context.data, body?.page)
          : undefined;
        if (run && !resolved)
          return Response.json({ error: "Check the current survey." }, { status: 400 });
        const request =
          run && resolved
            ? { ...input.data, previous: run.history, location: resolved.location }
            : input.data;
        const form = custom
          ? await models.propose(
              id,
              custom.id,
              request,
              signal,
              !!chosen.data,
              body?.taskModel,
              ref.data,
            )
          : await ai?.propose(id, request, signal, effort);
        if (!form)
          return Response.json({ error: "Wait ten seconds before trying again." }, { status: 429 });
        if (!run || !resolved) return Response.json(form);
        if (signal.aborted) return new Response(null, { status: 499 });
        const thread = await run.save(resolved.location, {
          prompt: input.data.prompt,
          content: "Prepared a survey for review.",
          ...proposalHistory(form, input.data.current),
        });
        return thread
          ? Response.json({ draft: form, thread })
          : Response.json(conflict, { status: 409 });
      } catch {
        return Response.json(
          {
            error:
              "The assistant did not return a usable draft. Try again or check the provider settings.",
          },
          { status: 502 },
        );
      }
    });
  });
  api.post("/workspace/surveys", async (c) => {
    const body = await c.req.json().catch(() => null);
    const input = draft.safeParse(body);
    if (!input.success) return c.json({ error: "Check the title, language and questions" }, 400);
    const batch = additions.partial().safeParse(body);
    if (!batch.success) return c.json(invalidTranslation, 400);
    const translations = batch.data.translations ?? [];
    const seen = new Set([input.data.language]);
    for (const version of translations) {
      if (seen.has(version.language) || !sameStructure(toForm(input.data), version))
        return c.json(invalidTranslation, 400);
      seen.add(version.language);
    }
    const [survey] = await db
      .insert(table)
      .values({ ...input.data, translations, ownerId: c.get("userId") })
      .returning();
    return c.json(survey, 201);
  });
  for (const action of ["delete", "restore", "purge"] as const) {
    api.post(`/workspace/surveys/:id/${action}`, async (c) => {
      const id = z.uuid().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Invalid survey." }, 400);
      const deleting = action === "delete";
      const confirmation =
        action === "purge"
          ? z
              .object({ deletedAt: z.string().min(1) })
              .safeParse(await c.req.json().catch(() => null))
          : undefined;
      if (confirmation && !confirmation.success) return c.json({ error: "Invalid survey." }, 400);
      const scope = and(
        eq(table.id, id.data),
        eq(table.ownerId, c.get("userId")),
        deleting ? isNull(table.deletedAt) : isNotNull(table.deletedAt),
      );
      return db.transaction(async (tx) => {
        // Serialize with translation saves and every path that reserves a call.
        const [row] = await tx
          .select({ id: table.id, deletedAt: table.deletedAt })
          .from(table)
          .where(scope)
          .for("update");
        if (!row) return c.json({ error: "Survey not found." }, 404);
        // A restore followed by another move to Trash invalidates older confirmations.
        if (confirmation && confirmation.data.deletedAt !== row.deletedAt)
          return c.json({ error: "Survey not found." }, 404);
        if (action !== "restore" && (await hasPendingCalls(tx, row.id)))
          return c.json(
            {
              error:
                "Resolve pending calls or campaigns in Call history before deleting this survey.",
            },
            409,
          );
        if (deleting)
          await tx
            .update(dispatchInvitations)
            .set(clearRetry)
            .where(
              inArray(
                dispatchInvitations.jobId,
                tx
                  .select({ id: dispatchJobs.id })
                  .from(dispatchJobs)
                  .where(eq(dispatchJobs.surveyId, row.id)),
              ),
            );
        if (action === "purge") {
          // Media and turn events cascade. Keep dispatch accounting and opt-outs intact.
          await tx.delete(turnSessions).where(eq(turnSessions.surveyId, row.id));
          await tx.delete(calls).where(eq(calls.surveyId, row.id));
          await tx.delete(campaigns).where(eq(campaigns.surveyId, row.id));
          await tx.delete(table).where(scope);
          return c.json({ ok: true });
        }
        await tx
          .update(table)
          .set({ deletedAt: deleting ? sql`now()` : null })
          .where(scope);
        return c.json({ ok: true });
      });
    });
  }
  api.post("/workspace/surveys/:id/:action{translations|rename}", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    const body = await c.req.json().catch(() => null);
    const renaming = c.req.param("action") === "rename";
    const batch = renaming ? renameSurvey.safeParse(body) : additions.safeParse(body);
    if (!id.success || !batch.success)
      return c.json(
        renaming ? { error: "Check the survey title and language." } : invalidTranslation,
        400,
      );
    const owner = activeSurvey(c.get("userId"), id.data);
    return db.transaction(async (tx) => {
      // Serialize concurrent additions without replacing a version already used by a call.
      const [survey] = await tx.select().from(table).where(owner).for("update");
      if (!survey) return c.json({ error: "Survey not found." }, 404);
      let title = survey.title;
      let updateTranslations = !!batch.data.translations;
      const translations = [...survey.translations];
      if ("previousTitle" in batch.data) {
        const change = batch.data;
        const current = surveyVersion(survey, change.language);
        if (!current) return c.json({ error: "Survey language not found." }, 404);
        if (current.title !== change.previousTitle && current.title !== change.title)
          return c.json(
            { error: "The title changed elsewhere. Reload the survey before renaming it." },
            409,
          );
        if (change.language === survey.language) title = change.title;
        else {
          updateTranslations = true;
          const index = translations.findIndex((v) => v.language === change.language);
          translations[index] = { ...toForm(current), title: change.title };
        }
      }
      const source = formSchema.safeParse(toForm(survey));
      for (const version of batch.data.translations ?? []) {
        if (!source.success) return c.json(invalidTranslation, 400);
        if (version.language === survey.language || !sameStructure(source.data, version))
          return c.json(invalidTranslation, 400);
        const existing = translations.find((v) => v.language === version.language);
        if (existing) {
          if (!isDeepStrictEqual(existing, version)) return c.json(invalidTranslation, 409);
        } else translations.push(version);
      }
      const [updated] = await tx
        .update(table)
        .set({ title, translations: updateTranslations ? translations : undefined })
        .where(owner)
        .returning();
      return c.json(updated);
    });
  });
  api.post("/workspace/surveys/:id/calls", async (c) => {
    const parsed = start.safeParse(await c.req.json().catch(() => null));
    const surveyId = z.uuid().safeParse(c.req.param("id"));
    if (!parsed.success || !surveyId.success)
      return c.json({ error: "Check call details and consent" }, 400);
    const input = parsed.data;
    const [original] = await db
      .select()
      .from(table)
      .where(activeSurvey(c.get("userId"), surveyId.data));
    if (!original) return c.json({ error: "Survey not found" }, 404);
    const survey = surveyVersion(original, input.language);
    if (!survey) return c.json(invalidTranslation, 400);
    if (!hasCalling(survey.language))
      return c.json({ error: "Choose a language supported by Sarvam Voice Agents." }, 400);
    if (!phoneCompatible(survey.fields))
      return c.json({ error: "Device inputs cannot be collected over the phone." }, 400);
    const { dial, dispatch } = await calling(c.get("userId"));
    if (!dial) return c.json({ error: "Phone calls are disabled" }, 503);
    if (dispatch) return queueDirect(c, db, dispatch, survey, input);
    if (input.retryOf || input.maxRetries)
      return c.json({ error: "Retries require the dispatch worker." }, 503);
    // Reserve the client-generated request ID before dialing. Never retry an ambiguous delivery.
    const token = randomBytes(32).toString("hex");
    const reserved = await db.transaction(async (tx) => {
      if (!(await lockActiveSurvey(tx, c.get("userId"), survey.id))) return;
      return tx
        .insert(calls)
        .values({
          id: input.id,
          surveyId: survey.id,
          surveyLanguage: survey.language,
          mode: input.mode,
          status: "pending",
          callbackHash: digest(token).toString("hex"),
        })
        .onConflictDoNothing()
        .returning({ id: calls.id });
    });
    if (!reserved) return c.json({ error: "Survey not found." }, 404);
    const pending = and(eq(calls.id, input.id), eq(calls.status, "pending"));
    if (!reserved.length) return c.json({ error: "Call already submitted" }, 409);
    try {
      const attempt = await dial(survey, input.phone, token);
      await db.update(calls).set({ attemptId: attempt, status: "submitted" }).where(pending);
      return c.json({ id: input.id }, 202);
    } catch {
      await db.update(calls).set({ status: "unknown" }).where(pending);
      return c.json({ error: "Check Sarvam before dialing again. Call status is unknown." }, 502);
    }
  });

  return api;
}
