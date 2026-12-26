import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
  type Answer,
  answerError,
  automatic,
  displayAnswer,
  phoneCompatible,
  toForm,
  walk,
} from "../builder";
import type { Survey } from "../shared";
import type { Database } from "./db";
import { calls, surveysTable as surveys } from "./schema";

const query = z.object({
  survey: z.uuid().optional(),
  mode: z.enum(["phone", "practice"]).default("phone"),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
const sample = z.object({
  id: z.uuid(),
  answers: z
    .array(z.union([z.string().max(2000), z.array(z.string().max(80)).max(11)]).nullable())
    .min(1)
    .max(10),
});

export function testAnswers(survey: Survey, values: (Answer | null)[]) {
  const { fields } = toForm(survey);
  if (!phoneCompatible(fields) || fields.length !== values.length) return;
  const provided = new Map<string, Answer>();
  let hasAnswer = false;
  for (const [i, f] of fields.entries()) {
    const { current, answers } = walk(fields, provided);
    const value = values[i];
    if (current !== f) {
      if (value !== null) return;
      continue;
    }
    if (value == null) return;
    const answer = typeof value === "string" ? value.trim() : value;
    if (f.kind === "note") {
      if (answer !== "") return;
    } else {
      if (answerError(f, answer, answers, fields)) return;
      if (answer.length) hasAnswer = true;
    }
    provided.set(f.id, answer);
  }
  const { current, answers } = walk(fields, provided);
  if (current || !hasAnswer) return;
  return fields.map((f) =>
    automatic(f.kind) ? null : displayAnswer(f, answers.get(f.id) ?? "") || null,
  );
}

// Bun SQL can store a serialized JSON array as a jsonb string. Decode it for
// SQL checks just as the Drizzle reader does when loading saved questions.
const fields = sql`(case when jsonb_typeof(${surveys.fields}) = 'string'
  then (${surveys.fields} #>> '{}')::jsonb else ${surveys.fields} end)`;

// A connected call with only a note, constant or calculation is not a response.
export const hasResponse = and(
  eq(calls.status, "connected"),
  sql`exists(select 1 from unnest(${calls.answers}) with ordinality as a(value,n)
    where btrim(a.value) <> '' and coalesce(${fields}->(a.n::int-1)->>'kind','text') not in ('hidden','calculate','note'))`,
);

export function responseRoutes(db: Database) {
  const router = new Hono<{ Variables: { userId: string } }>();
  router.get("/responses", async (c) => {
    const input = query.safeParse(c.req.query());
    if (!input.success) return c.json({ error: "Check the response filters." }, 400);
    const { survey, mode, page } = input.data;
    const size = 25;
    const results = await db
      .select({
        id: calls.id,
        surveyId: calls.surveyId,
        mode: calls.mode,
        campaignId: calls.campaignId,
        answers: calls.answers,
        createdAt: calls.createdAt,
        finishedAt: calls.finishedAt,
        total: sql<number>`count(*) over()::int`,
      })
      .from(calls)
      .innerJoin(surveys, eq(calls.surveyId, surveys.id))
      .where(
        and(
          eq(surveys.ownerId, c.get("userId")),
          eq(calls.mode, mode),
          hasResponse,
          survey ? eq(calls.surveyId, survey) : undefined,
        ),
      )
      .orderBy(desc(calls.createdAt), desc(calls.id))
      .limit(size)
      .offset((page - 1) * size);
    return c.json({
      total: results[0]?.total ?? 0,
      size,
      items: results.map(({ total, ...item }) => item),
    });
  });
  router.post("/surveys/:id/test-responses", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    const body = sample.safeParse(await c.req.json().catch(() => null));
    if (!id.success || !body.success) return c.json({ error: "Invalid test response." }, 400);
    const [survey] = await db
      .select()
      .from(surveys)
      .where(and(eq(surveys.id, id.data), eq(surveys.ownerId, c.get("userId"))));
    if (!survey) return c.json({ error: "Survey not found." }, 404);
    const answers = testAnswers(survey, body.data.answers);
    if (!answers)
      return c.json({ error: "Complete the demo with at least one valid answer." }, 400);
    const rows = await db
      .insert(calls)
      .values({
        id: body.data.id,
        surveyId: survey.id,
        mode: "practice",
        status: "connected",
        answers,
        finishedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: calls.id });
    if (!rows.length) {
      const [prior] = await db
        .select({ answers: calls.answers })
        .from(calls)
        .where(
          and(
            eq(calls.id, body.data.id),
            eq(calls.surveyId, survey.id),
            eq(calls.mode, "practice"),
          ),
        );
      if (!prior || JSON.stringify(answers) !== JSON.stringify(prior.answers))
        return c.json({ error: "Restart the demo to save a new test." }, 409);
    }
    return c.json({ id: body.data.id }, rows.length ? 201 : 200);
  });
  return router;
}
