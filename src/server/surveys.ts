import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { proposalRequest } from "../assistant";
import { formSchema, phoneCompatible, toDraft } from "../builder";
import { languages } from "../shared";
import type { assistant } from "./assistant";
import type { Auth } from "./auth";
import { type campaignClient, campaignRoutes } from "./campaigns";
import type { Database } from "./db";
import { demoRoutes } from "./demo";
import { responseRoutes } from "./responses";
import { collectAnswers, type Dial, phone, resultSchema } from "./sarvam";
import { calls, surveysTable as table } from "./schema";

const legacy = z.object({
  fields: z.null().optional(),
  title: z.string().trim().min(1).max(100),
  language: z.enum(languages),
  questions: z.array(z.string().trim().min(1).max(400)).min(1).max(10),
});
const draft = z.union([legacy, formSchema.transform(toDraft)]);
const start = z.object({ mode: z.literal("phone"), id: z.uuid(), phone, consent: z.literal(true) });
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
  api.route("/", campaignRoutes(db, operator, client));
  api.route("/workspace", responseRoutes(db));
  api.route("/workspace/demo", demoRoutes(ai));
  api.get("/workspace/data", async (c) => {
    const owner = eq(table.ownerId, c.get("userId"));
    const surveys = await db.select().from(table).where(owner).orderBy(desc(table.createdAt));
    const history = await db
      .select({
        id: calls.id,
        surveyId: calls.surveyId,
        mode: calls.mode,
        campaignId: calls.campaignId,
        status: calls.status,
        answers: calls.answers,
        createdAt: calls.createdAt,
      })
      .from(calls)
      .innerJoin(table, eq(table.id, calls.surveyId))
      .where(and(owner, eq(calls.mode, "phone")))
      .orderBy(desc(calls.createdAt))
      .limit(100);
    return c.json({
      surveys,
      calls: history,
      assistant: ai?.enabled(c.get("userId")) ? ai.provider : undefined,
      live: !!dial && operator === c.get("userId"),
    });
  });
  api.post("/workspace/assist", async (c) => {
    const id = c.get("userId");
    if (!ai?.enabled(id))
      return c.json({ error: "AI drafting is disabled for this account." }, 403);
    const input = proposalRequest.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Check the request and current questions." }, 400);
    try {
      const form = await ai.propose(id, input.data);
      if (!form) return c.json({ error: "Wait ten seconds before trying again." }, 429);
      return c.json(form);
    } catch {
      return c.json(
        {
          error:
            "The assistant did not return a usable draft. Try again or check the provider settings.",
        },
        502,
      );
    }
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
    if (!phoneCompatible(survey.fields))
      return c.json({ error: "Device inputs cannot be collected over the phone." }, 400);
    if (!dial || operator !== c.get("userId"))
      return c.json({ error: "Phone calls are disabled" }, 503);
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

  api.post("/sarvam/result", async (c) => {
    const parsed = resultSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid result" }, 400);
    const { attempt_id, status, webhook_config, final_agent_variables } = parsed.data;
    const hash = digest(webhook_config.metadata.token).toString("hex");
    const matches = and(
      eq(calls.callbackHash, hash),
      or(isNull(calls.attemptId), eq(calls.attemptId, attempt_id)),
    );
    const [call] = await db
      .select({ finishedAt: calls.finishedAt, questions: table.questions, fields: table.fields })
      .from(calls)
      .innerJoin(table, eq(calls.surveyId, table.id))
      .where(matches);
    if (!call) return c.json({ error: "Unknown attempt" }, 403);
    if (!call.finishedAt) {
      const answers = collectAnswers(call, final_agent_variables);
      await db
        .update(calls)
        .set({
          status,
          attemptId: attempt_id,
          finishedAt: new Date(),
          answers: status === "connected" ? answers : null,
        })
        .where(and(matches, isNull(calls.finishedAt)));
    }
    return c.json({ ok: true });
  });
  return api;
}
