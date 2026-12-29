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

import { and, desc, eq, or, sql } from "drizzle-orm";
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
import { languages, type Survey, surveyVersion } from "../shared";
import { mediaColumns, mediaEligible } from "./call-media";
import type { Database } from "./db";
import { calls, campaigns, surveysTable as surveys } from "./schema";
import { lockActiveSurvey } from "./survey-access";

const query = z
  .object({
    includeReview: z.literal("1").optional(),
    survey: z.uuid().optional(),
    campaign: z.uuid().optional(),
    mode: z.enum(["phone", "practice"]).default("phone"),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
  })
  .refine(({ campaign, mode }) => !campaign || mode === "phone");
const sample = z.object({
  language: z.enum(languages).optional(),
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
      if (!f.participation && answer.length) hasAnswer = true;
    }
    provided.set(f.id, answer);
  }
  const { current, answers } = walk(fields, provided);
  if (current || !hasAnswer) return;
  return fields.map((f) =>
    f.participation || automatic(f.kind) ? null : displayAnswer(f, answers.get(f.id) ?? "") || null,
  );
}

// Bun SQL can store a serialized JSON array as a jsonb string. Decode it for
// SQL checks just as the Drizzle reader does when loading saved questions.
const fields = sql`(case when jsonb_typeof(${surveys.fields}) = 'string'
  then (${surveys.fields} #>> '{}')::jsonb else ${surveys.fields} end)`;

// A connected call with only a note, constant or calculation is not a response.
export const hasResponse = and(
  eq(calls.status, "connected"),
  sql`(${calls.quality} is null or ${calls.quality} in ('complete','partial'))`,
  sql`exists(select 1 from unnest(${calls.answers}) with ordinality as a(value,n)
    where btrim(a.value) <> '' and coalesce(${fields}->(a.n::int-1)->>'participation','false') <> 'true' and coalesce(${fields}->(a.n::int-1)->>'kind','text') not in ('hidden','calculate','note'))`,
);

export function responseRoutes(db: Database) {
  const router = new Hono<{ Variables: { userId: string } }>();
  router.get("/responses", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const input = query.safeParse(c.req.query());
    if (!input.success) return c.json({ error: "Check the response filters." }, 400);
    const { survey, mode, page, campaign: campaignId } = input.data;
    const owner = eq(surveys.ownerId, c.get("userId"));
    const scope = survey ? eq(surveys.id, survey) : undefined;
    // An owned campaign may exist before its first answered call.
    const [campaign] = campaignId
      ? await db
          .select({ id: campaigns.id, name: campaigns.name, surveyId: campaigns.surveyId })
          .from(campaigns)
          .innerJoin(surveys, eq(campaigns.surveyId, surveys.id))
          .where(and(owner, scope, eq(campaigns.id, campaignId)))
      : [];
    if (campaignId && !campaign) return c.json({ error: "Campaign not found." }, 404);
    const size = 25;
    const results = await db
      .select({
        ...mediaColumns,
        durationSeconds: calls.durationSeconds,
        agentVersion: calls.agentVersion,
        id: calls.id,
        surveyId: calls.surveyId,
        surveyLanguage: calls.surveyLanguage,
        mode: calls.mode,
        campaignId: campaigns.id,
        campaignName: campaigns.name,
        answers: calls.answers,
        createdAt: calls.createdAt,
        finishedAt: calls.finishedAt,
        quality: calls.quality,
        spokenLanguage: calls.spokenLanguage,
        total: sql<number>`count(*) over()::int`,
      })
      .from(calls)
      .innerJoin(surveys, eq(calls.surveyId, surveys.id))
      .leftJoin(
        campaigns,
        and(
          eq(calls.campaignId, campaigns.id),
          eq(calls.surveyId, campaigns.surveyId),
          eq(calls.mode, "phone"),
        ),
      )
      .where(
        and(
          owner,
          scope,
          eq(calls.mode, mode),
          input.data.includeReview
            ? or(hasResponse, and(mediaEligible, eq(calls.quality, "review")))
            : hasResponse,
          campaign ? eq(campaigns.id, campaign.id) : undefined,
        ),
      )
      .orderBy(desc(calls.createdAt), desc(calls.id))
      .limit(size)
      .offset((page - 1) * size);
    return c.json({
      campaign,
      total: results[0]?.total ?? 0,
      size,
      items: results.map(({ total, ...item }) => item),
    });
  });
  router.post("/surveys/:id/test-responses", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    const body = sample.safeParse(await c.req.json().catch(() => null));
    if (!id.success || !body.success) return c.json({ error: "Invalid test response." }, 400);
    // Keep the survey active until the test response commits. History remains
    // readable if the owner moves the survey to Trash afterwards.
    return db.transaction(async (tx) => {
      const original = await lockActiveSurvey(tx, c.get("userId"), id.data);
      if (!original) return c.json({ error: "Survey not found." }, 404);
      const survey = surveyVersion(original, body.data.language);
      if (!survey) return c.json({ error: "Invalid test response." }, 400);
      const answers = testAnswers(survey, body.data.answers);
      if (!answers)
        return c.json({ error: "Complete the demo with at least one valid answer." }, 400);
      const rows = await tx
        .insert(calls)
        .values({
          id: body.data.id,
          surveyId: survey.id,
          surveyLanguage: survey.language,
          mode: "practice",
          status: "connected",
          answers,
          finishedAt: new Date(),
        })
        .onConflictDoNothing()
        .returning({ id: calls.id });
      if (!rows.length) {
        const [prior] = await tx
          .select({ answers: calls.answers, language: calls.surveyLanguage })
          .from(calls)
          .where(
            and(
              eq(calls.id, body.data.id),
              eq(calls.surveyId, survey.id),
              eq(calls.mode, "practice"),
            ),
          );
        if (
          !prior ||
          (prior.language ?? original.language) !== survey.language ||
          JSON.stringify(answers) !== JSON.stringify(prior.answers)
        )
          return c.json({ error: "Restart the demo to save a new test." }, 409);
      }
      return c.json({ id: body.data.id }, rows.length ? 201 : 200);
    });
  });
  return router;
}
