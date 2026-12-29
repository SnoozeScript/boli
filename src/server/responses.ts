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

import { and, desc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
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
import {
  languages,
  type ResponseFilter,
  responseFilters,
  responsePageSize,
  type Survey,
  surveyVersion,
} from "../shared";
import { reportingCampaign } from "./attempt-history";
import { mediaColumns } from "./call-media";
import type { Database } from "./db";
import { calls, campaigns, dispatchJobs, surveysTable as surveys } from "./schema";
import { lockActiveSurvey } from "./survey-access";
import { classifyAnswers } from "./turns-result";

const query = z
  .object({
    filter: z.enum(responseFilters).optional(),
    allCalls: z.literal("1").optional(),
    survey: z.uuid().optional(),
    testRun: z.uuid().optional(),
    campaign: z.uuid().optional(),
    mode: z.enum(["phone", "practice"]).default("phone"),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
  })
  .refine(({ testRun, mode }) => !testRun || mode === "practice")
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

export function phoneCallFilter(filter?: ResponseFilter) {
  switch (filter) {
    case "review":
      return eq(calls.quality, "review");
    case "confirmed":
      return and(hasResponse, isNotNull(calls.confirmedAt));
    case "validated":
      return and(hasResponse, isNull(calls.confirmedAt));
    case "unanswered":
      return sql`coalesce(${calls.quality},'') <> 'review' and not coalesce(${hasResponse},false)`;
    default:
      return undefined;
  }
}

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
    const size = responsePageSize;
    const results = await db
      .select({
        ...mediaColumns,
        status: calls.status,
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
          eq(reportingCampaign, campaigns.id),
          eq(calls.surveyId, campaigns.surveyId),
          eq(calls.mode, "phone"),
        ),
      )
      .where(
        and(
          owner,
          scope,
          eq(calls.mode, mode),
          input.data.testRun ? eq(calls.id, input.data.testRun) : undefined,
          input.data.allCalls && mode === "phone"
            ? phoneCallFilter(input.data.filter)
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
  router.post("/calls/:id/confirm", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    const body = z
      .object({ answers: z.array(z.string().trim().max(2000).nullable()).min(1).max(10) })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!id.success || !body.success) return c.json({ error: "Check the answers." }, 400);
    try {
      return await db.transaction(async (tx) => {
        const [record] = await tx
          .select({
            call: calls,
            survey: surveys,
            participationId: dispatchJobs.participationFieldId,
          })
          .from(calls)
          .innerJoin(surveys, eq(surveys.id, calls.surveyId))
          .leftJoin(
            dispatchJobs,
            eq(dispatchJobs.id, sql`coalesce(${calls.campaignId},${calls.id})`),
          )
          .where(
            and(
              eq(calls.id, id.data),
              eq(calls.mode, "phone"),
              eq(surveys.ownerId, c.get("userId")),
            ),
          )
          .for("update", { of: calls });
        if (!record) return c.json({ error: "Call not found." }, 404);
        const { call, participationId } = record;
        if (
          call.status !== "connected" ||
          call.quality !== "review" ||
          call.userSpeech === false ||
          ["declined", "withdrawn"].includes(call.participation ?? "")
        )
          return c.json({ error: "This call cannot be confirmed. Refresh its details." }, 409);
        const survey = surveyVersion(record.survey, call.surveyLanguage);
        if (!survey || body.data.answers.length !== survey.questions.length)
          return c.json({ error: "Check the survey version." }, 400);
        const fields = toForm(survey).fields;
        const variables: Record<string, string> = {};
        for (const [i, f] of fields.entries()) {
          const slot = `answer_${i + 1}`;
          if (f.participation || f.id === participationId) {
            if (call.participation !== "agreed")
              return c.json({ error: "Recorded agreement is required for this survey." }, 409);
            variables[slot] = "Yes";
          } else if (!automatic(f.kind) && f.kind !== "note")
            variables[slot] = body.data.answers[i] ?? "";
        }
        let issue = "";
        const result = classifyAnswers(survey, variables, participationId, (message) => {
          issue = message;
        });
        if (result.quality !== "complete" && result.quality !== "partial")
          return c.json(
            {
              error:
                issue ||
                (result.quality === "review"
                  ? "Check the survey participation setting."
                  : "Enter at least one recorded answer."),
            },
            422,
          );
        if (call.runId) {
          const [duplicate] = await tx
            .select({ id: calls.id })
            .from(calls)
            .where(
              and(
                eq(calls.runId, call.runId),
                ne(calls.id, call.id),
                sql`${calls.quality} in ('complete','partial')`,
              ),
            )
            .limit(1);
          if (duplicate)
            return c.json(
              { error: "Another response is already counted for this invitation." },
              409,
            );
        }
        const confirmedAt = new Date();
        const update = { quality: result.quality, answers: result.answers, confirmedAt };
        await tx.update(calls).set(update).where(eq(calls.id, call.id));
        return c.json(update);
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.cause as { code?: string } | undefined)?.code === "23505"
      )
        return c.json({ error: "This invitation already has a response." }, 409);
      throw error;
    }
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
