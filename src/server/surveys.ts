import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { stream } from "hono/streaming";
import { z } from "zod";
import { discussion, proposalRequest } from "../assistant";
import { chatTarget } from "../assistant-history";
import { formSchema, phoneCompatible, toDraft } from "../builder";
import { assignedModel, assistantModel } from "../model-tasks";
import { hasCalling, languages } from "../shared";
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
import type { Auth } from "./auth";
import { type campaignClient, campaignRoutes } from "./campaigns";
import type { Database } from "./db";
import { demoRoutes } from "./demo";
import { type DispatchConfig, dispatchRoutes, queueDirect, suppressRun } from "./dispatch";
import { modelConfig, modelId } from "./model-config";
import { rehearsalRoutes } from "./rehearsal";
import { responseRoutes } from "./responses";
import { resultRoutes } from "./results";
import { type Dial, phone } from "./sarvam";
import { calls, dispatchJobs, surveysTable as table } from "./schema";
import { turnRoutes } from "./turns";

const legacy = z.object({
  fields: z.null().optional(),
  title: z.string().trim().min(1).max(100),
  language: z.enum(languages),
  questions: z.array(z.string().trim().min(1).max(400)).min(1).max(10),
});
const draft = z.union([legacy, formSchema.transform(toDraft)]);
const start = z.object({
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

// Long tool calls can outlast an idle HTTP connection. Only opted-in clients
// receive a streaming 200. Leading whitespace keeps the result valid JSON,
// and no partial model output is sent before validation finishes.
function assistantResponse(
  c: Context,
  run: (signal: AbortSignal, progress?: (name: string) => void) => Promise<Response>,
) {
  const protocol = c.req.header("X-Boli-Stream");
  const activity = protocol === "activity";
  if (!activity && protocol !== "1") return run(c.req.raw.signal);
  c.header("Content-Type", activity ? "application/x-ndjson" : "application/json; charset=utf-8");
  c.header("Cache-Control", "no-store, no-transform");
  c.header("X-Accel-Buffering", "no");
  return stream(c, async (output) => {
    const stop = new AbortController();
    output.onAbort(() => stop.abort());
    const signal = AbortSignal.any([c.req.raw.signal, stop.signal]);
    await output.write("\n");
    if (signal.aborted) return;
    const timer = setInterval(() => {
      if (!signal.aborted) void output.write("\n");
    }, 4000);
    try {
      const result = await run(
        signal,
        activity
          ? (tool) => {
              if (!signal.aborted) void output.write(`${JSON.stringify({ tool })}\n`);
            }
          : undefined,
      );
      if (!signal.aborted)
        await output.write(
          activity ? `${JSON.stringify({ result: await result.json() })}\n` : await result.text(),
        );
    } finally {
      clearInterval(timer);
    }
  });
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
  api.route("/", campaignRoutes(db, operator, client, dispatch));
  api.route("/", dispatchRoutes(db, dispatch));
  api.route("/", resultRoutes(db, process.env));
  api.route("/workspace/rehearsal", rehearsalRoutes(db, operator, process.env, origin));
  const models = modelConfig(db, process.env.BETTER_AUTH_SECRET ?? "", ai);
  api.route(
    "/",
    turnRoutes(
      db,
      process.env.SARVAM_TOOL_SECRET,
      async (tx, runId, optOut, participation) => {
        if (optOut) await suppressRun(tx, runId);
        await tx
          .update(calls)
          .set({ quality: participation, participation, answers: null })
          .where(eq(calls.runId, runId));
      },
      async (surveyId) => {
        if (!operator) return;
        const [owned] = await db
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.id, surveyId), eq(table.ownerId, operator)));
        if (!owned) return;
        return (await models.speech(operator)) ?? (ai?.enabled(operator) ? ai.speech : undefined);
      },
    ),
  );
  api.route("/workspace", responseRoutes(db));
  api.route("/workspace/models", models.routes);
  api.route("/workspace/threads", threadRoutes(db));
  api.route("/workspace/demo", demoRoutes(ai, models.speech, models.analysis));
  const summary = {
    reason: dispatchJobs.reason,
    id: calls.id,
    surveyId: calls.surveyId,
    mode: calls.mode,
    campaignId: calls.campaignId,
    status: calls.status,
    answers: calls.answers,
    createdAt: calls.createdAt,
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
      .innerJoin(table, eq(table.id, calls.surveyId))
      .leftJoin(dispatchJobs, eq(dispatchJobs.id, calls.id))
      .where(
        and(eq(table.ownerId, c.get("userId")), eq(calls.mode, "phone"), eq(calls.id, id.data)),
      );
    return row ? c.json(row) : c.json({ error: "Call not found." }, 404);
  });
  api.get("/workspace/data", async (c) => {
    const id = c.get("userId");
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
    const surveys = await db.select().from(table).where(owner).orderBy(desc(table.createdAt));
    const history = await db
      .select(summary)
      .from(calls)
      .innerJoin(table, eq(table.id, calls.surveyId))
      .leftJoin(dispatchJobs, eq(dispatchJobs.id, calls.id))
      .where(and(owner, eq(calls.mode, "phone")))
      .orderBy(desc(calls.createdAt))
      .limit(100);
    return c.json({
      surveys,
      calls: history,
      analysis: report || turn ? { report, turn } : undefined,
      assistant: profiles.some((profile) => profile.speech)
        ? "Sarvam"
        : ai?.enabled(id)
          ? ai.provider
          : undefined,
      draftModel,
      draftDefault:
        !draftModel && ai?.enabled(id) ? `${ai.defaultName} · ${ai.provider}` : undefined,
      liveAgent: dispatch && operator === id ? client?.agent : undefined,
      live: !!dial && operator === c.get("userId"),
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
      return assistantResponse(c, async (signal, progress) => {
        try {
          const context = await assistantContext(db, id, input.data, body?.page);
          if (!context)
            return Response.json(
              { error: "The current page or survey is unavailable. Refresh and try again." },
              { status: 400 },
            );
          const { messages, builder, scope } = context;
          const turn = assistantTurn(db, id, input.data, builder, scope, progress);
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
    return assistantResponse(c, async (signal) => {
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
    const input = draft.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Check the title, language and questions" }, 400);
    const [survey] = await db
      .insert(table)
      .values({ ...input.data, ownerId: c.get("userId") })
      .returning();
    return c.json(survey, 201);
  });
  api.post("/workspace/surveys/:id/calls", async (c) => {
    const parsed = start.safeParse(await c.req.json().catch(() => null));
    const surveyId = z.uuid().safeParse(c.req.param("id"));
    if (!parsed.success || !surveyId.success)
      return c.json({ error: "Check call details and consent" }, 400);
    const input = parsed.data;
    const [survey] = await db
      .select()
      .from(table)
      .where(and(eq(table.id, surveyId.data), eq(table.ownerId, c.get("userId"))));
    if (!survey) return c.json({ error: "Survey not found" }, 404);
    if (!hasCalling(survey.language))
      return c.json({ error: "Choose a language supported by Sarvam Voice Agents." }, 400);
    if (!phoneCompatible(survey.fields))
      return c.json({ error: "Device inputs cannot be collected over the phone." }, 400);
    if (!dial || operator !== c.get("userId"))
      return c.json({ error: "Phone calls are disabled" }, 503);
    if (dispatch) return queueDirect(c, db, dispatch, survey, input);
    // Reserve the client-generated request ID before dialing. Never retry an ambiguous delivery.
    const token = randomBytes(32).toString("hex");
    const reserved = await db
      .insert(calls)
      .values({
        id: input.id,
        surveyId: survey.id,
        mode: input.mode,
        status: "pending",
        callbackHash: digest(token).toString("hex"),
      })
      .onConflictDoNothing()
      .returning({ id: calls.id });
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
