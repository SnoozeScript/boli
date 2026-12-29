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

import { tool } from "ai";
import { and, count, desc, eq, max, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import {
  choices,
  type Field,
  type Form,
  type Group,
  numeric,
  privateField,
  type Rule,
  toForm,
} from "../builder";
import { type ResponseFilter, responsePageSize } from "../shared";
import type { Database } from "./db";
import { hasResponse, phoneCallFilter } from "./responses";
import { calls, campaigns, modelProfiles, surveysTable as surveys } from "./schema";
import { activeSurvey } from "./survey-access";

const page = z.number().int().min(1).max(1000000).optional();
const surveyId = z.uuid();
const mode = z
  .enum(["phone", "practice"])
  .optional()
  .describe("Defaults to the active response tab or phone. Use practice for saved tests.");
const size = 8;
const missing = { error: "Survey not found." };
const hidden = "[redacted]";

// Tools must never return database exceptions, which can contain SQL parameters.
function readTool<Shape extends z.ZodRawShape>(
  description: string,
  shape: Shape,
  read: (params: z.output<z.ZodObject<Shape>>) => Promise<unknown>,
) {
  const inputSchema = z.strictObject(shape);
  return tool<z.output<typeof inputSchema>, unknown, Record<string, unknown>>({
    description,
    inputSchema,
    execute: async (args) => {
      const input = inputSchema.safeParse(args);
      if (!input.success) return { error: "Invalid filters." };
      try {
        return await read(input.data);
      } catch {
        return { error: "Workspace data is temporarily unavailable." };
      }
    },
  });
}

export function safeText(value: string) {
  return value
    .replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|[a-z0-9_+/=-]{28,}/giu, hidden)
    .replace(/(?:\+?\p{Nd}[\s()./–-]*){7,}/gu, hidden)
    .replace(/\b(?:api[-_ ]?key|secret|password|token|bearer)\s*[:=]?\s*\S+/giu, hidden);
}
function privateAnswer(f: Field) {
  return (
    privateField(f) ||
    f.kind === "url" ||
    /\b(?:phone number|mobile number|telephone|whatsapp|e-?mail|contact number|full name|home address)\b/i.test(
      f.text,
    )
  );
}
export function surveyQuestions(fields: Field[], from: number, budget = 14000) {
  const sensitive = new Set(fields.filter(privateAnswer).map((f) => f.id));
  function rule(r: Rule) {
    const redact = sensitive.has(r.source) || (r.reference && sensitive.has(r.reference));
    return {
      source: r.source,
      op: r.op,
      reference: r.reference,
      value: redact ? hidden : safeText(r.value),
      values: redact ? undefined : r.values?.map(safeText),
      upper: redact || !r.upper ? undefined : safeText(r.upper),
    };
  }
  function condition(g: Group) {
    return { match: g.match, rules: g.rules.map(rule) };
  }
  const questions = [];
  let remaining = budget;
  for (let i = from - 1; i < fields.length; i++) {
    const f = fields[i];
    if (!f) continue;
    const main = {
      number: i + 1,
      id: f.id,
      text: safeText(f.text),
      kind: f.kind,
      required: f.required,
      participation: f.participation,
    };
    const detail = {
      ...main,
      min: f.min,
      max: f.max,
      step: f.step,
      options: f.options.map(safeText),
      rows: f.rows?.map(safeText),
      spokenOptions: f.spokenOptions?.map(safeText),
      section: f.section && safeText(f.section),
      hint: f.hint && safeText(f.hint),
      guidance: f.guidance && safeText(f.guidance),
      requiredMessage: f.requiredMessage && safeText(f.requiredMessage),
      invalidMessage: f.invalidMessage && safeText(f.invalidMessage),
      calculation: f.calculation,
      other: f.other,
      defaultValue: !privateAnswer(f) && f.defaultValue ? safeText(f.defaultValue) : undefined,
      ...condition(f),
      groups: f.groups?.map(condition),
      requiredIf: f.requiredIf && condition(f.requiredIf),
      sectionIf: f.sectionIf && condition(f.sectionIf),
      checks: f.checks?.map(rule),
      checkMatch: f.checkMatch,
      routes: f.routes?.map((r) => ({
        ...condition(r),
        to: r.to,
        groups: r.groups?.map(condition),
      })),
    };
    const length = JSON.stringify(detail).length;
    if (length > remaining && questions.length) break;
    questions.push(length > remaining ? { ...main, logicTruncated: true } : detail);
    remaining -= length;
  }
  const next = from + questions.length;
  return { questions, nextQuestion: next <= fields.length ? next : null };
}
// The provider needs question IDs and branching structure, never hidden constants.
// Keep the original form on the server for lossless partial edits.
export function surveyContext(form: Form) {
  const { questions, nextQuestion } = surveyQuestions(form.fields, 1);
  return {
    title: safeText(form.title),
    language: form.language,
    fields: questions.map(({ number: _, ...f }) => f),
    ...(nextQuestion && {
      nextQuestion,
      remaining: form.fields
        .slice(nextQuestion - 1)
        .map((f) => ({ id: f.id, kind: f.kind, text: safeText(f.text) })),
    }),
  };
}

function paged<T, U>(rows: T[], current: number, map: (row: T) => U, perPage = size) {
  return {
    page: current,
    nextPage: rows.length > perPage ? current + 1 : null,
    items: rows.slice(0, perPage).map(map),
  };
}

export type WorkspaceScope = {
  surveyId?: string;
  campaignId?: string;
  mode?: "phone" | "practice";
  search?: string;
  responses?: { page: number; filter?: ResponseFilter };
};

export function workspaceTools(
  db: Database,
  uid: string,
  { includeAnswers }: { includeAnswers: boolean },
  scope: WorkspaceScope = {},
) {
  const owned = (id?: string) => activeSurvey(uid, id);
  const label = { surveyId: surveys.id, title: surveys.title, language: surveys.language };
  const connected = eq(calls.surveyId, surveys.id);
  const scopedSurvey = surveyId
    .nullable()
    .optional()
    .describe("Defaults to the active saved survey. Pass null for all surveys.");
  const allCampaigns = z
    .boolean()
    .optional()
    .describe("Ignore the active campaign filter only when explicitly comparing across campaigns.");
  function responseFilter(
    id: string | null | undefined,
    source: "phone" | "practice",
    all = false,
    selection: "answered" | "visible" | "attempts" = "answered",
  ) {
    const campaignId =
      !all && id === scope.surveyId && source === "phone" ? scope.campaignId : undefined;
    return and(
      // All-survey pages count calls from Trash. Preserve their positions
      // and replace them with placeholders before returning tool results.
      selection === "visible" && !id ? eq(surveys.ownerId, uid) : owned(id ?? undefined),
      eq(calls.mode, source),
      campaignId ? eq(calls.campaignId, campaignId) : undefined,
      selection === "attempts"
        ? undefined
        : selection === "visible" && source === "phone"
          ? phoneCallFilter(scope.responses?.filter)
          : hasResponse,
    );
  }
  const survey = async (id: string) =>
    (
      await db
        .select({
          ...label,
          questions: surveys.questions,
          fields: surveys.fields,
          createdAt: surveys.createdAt,
        })
        .from(surveys)
        .where(owned(id))
        .limit(1)
    )[0];

  return {
    workspaceSummary: readTool(
      "Get totals for active surveys, phone outcomes, language counts, saved tests, campaigns and recent dates. Workspace tools exclude surveys in Trash.",
      {},
      async () => {
        const [languages, outcomes, [campaignSummary], models] = await Promise.all([
          db
            .select({
              language: surveys.language,
              surveys: count(),
              latest: max(surveys.createdAt),
            })
            .from(surveys)
            .where(owned())
            .groupBy(surveys.language)
            .orderBy(desc(max(surveys.createdAt))),
          db
            .select({
              mode: calls.mode,
              status: calls.status,
              attempts: count(),
              latest: max(calls.createdAt),
              responses: sql<number>`count(*) filter (where ${hasResponse})::int`,
            })
            .from(calls)
            .innerJoin(surveys, connected)
            .where(owned())
            .groupBy(calls.mode, calls.status)
            .orderBy(desc(max(calls.createdAt))),
          db
            .select({ total: count(), latest: max(campaigns.createdAt) })
            .from(campaigns)
            .innerJoin(surveys, eq(surveys.id, campaigns.surveyId))
            .where(owned()),
          db
            .select({ active: modelProfiles.active, speech: modelProfiles.speech })
            .from(modelProfiles)
            .where(eq(modelProfiles.userId, uid))
            .limit(20),
        ]);
        const phone = outcomes.filter((o) => o.mode === "phone");
        return {
          surveys: languages.reduce((n, l) => n + l.surveys, 0),
          languages,
          phoneCalls: phone.reduce((n, c) => n + c.attempts, 0),
          latestCall: phone[0]?.latest ?? null,
          callOutcomes: Object.fromEntries(phone.map((o) => [o.status, o.attempts])),
          responses: phone.reduce((n, c) => n + c.responses, 0),
          testResponses: outcomes
            .filter((o) => o.mode === "practice")
            .reduce((n, c) => n + c.responses, 0),
          campaigns: campaignSummary?.total ?? 0,
          latestCampaign: campaignSummary?.latest ?? null,
          savedModels: models.length,
          customAssistantSelected: models.some((m) => m.active),
          savedSpeechKeySelected: models.some((m) => m.speech),
        };
      },
    ),
    listSurveys: readTool(
      "Find surveys by title or language. Returns surveyId for other tools, newest first.",
      {
        search: z
          .string()
          .trim()
          .max(100)
          .optional()
          .describe("Defaults to the page search. Use an empty string for all."),
        page,
      },
      async ({ search = scope.search, page = 1 }) => {
        const rows = await db
          .select({
            ...label,
            createdAt: surveys.createdAt,
            questions: sql<number>`cardinality(${surveys.questions})`,
          })
          .from(surveys)
          .where(
            and(
              owned(),
              search
                ? sql`(position(lower(${search}) in lower(${surveys.title}))>0 or position(lower(${search}) in lower(${surveys.language}::text))>0)`
                : undefined,
            ),
          )
          .orderBy(desc(surveys.createdAt), desc(surveys.id))
          .limit(size + 1)
          .offset((page - 1) * size);
        return paged(rows, page, (row) => ({ ...row, title: safeText(row.title) }));
      },
    ),
    readSurvey: readTool(
      "Read saved survey questions, IDs and skip logic. Continue at nextQuestion when provided.",
      {
        surveyId: surveyId.optional(),
        fromQuestion: z.number().int().min(1).max(10).optional(),
      },
      async ({ surveyId = scope.surveyId, fromQuestion = 1 }) => {
        if (!surveyId) return { error: "Choose a saved survey first." };
        const row = await survey(surveyId);
        if (!row) return missing;
        return {
          surveyId,
          title: safeText(row.title),
          language: row.language,
          createdAt: row.createdAt,
          ...surveyQuestions(toForm(row).fields, fromQuestion),
        };
      },
    ),
    listCalls: readTool(
      "List phone attempts and outcomes for the active survey and campaign. For rows on the Responses screen use listResponses.",
      {
        surveyId: scopedSurvey,
        allCampaigns,
        page,
      },
      async ({ surveyId = scope.surveyId, page = 1, allCampaigns }) => {
        const rows = await db
          .select({
            ...label,
            status: calls.status,
            createdAt: calls.createdAt,
            finishedAt: calls.finishedAt,
            hasResponse: sql<boolean>`(${hasResponse})`,
          })
          .from(calls)
          .innerJoin(surveys, connected)
          .where(responseFilter(surveyId, "phone", allCampaigns, "attempts"))
          .orderBy(desc(calls.createdAt), desc(calls.id))
          .limit(size + 1)
          .offset((page - 1) * size);
        return paged(rows, page, (row) => ({ ...row, title: safeText(row.title) }));
      },
    ),
    listCampaigns: readTool(
      "List calling campaigns with names, status, time windows, recipient counts, call attempts and responses.",
      {
        surveyId: scopedSurvey,
        page,
      },
      async ({ surveyId = scope.surveyId, page = 1 }) => {
        const rows = await db
          .select({
            ...label,
            name: campaigns.name,
            status: campaigns.status,
            start: campaigns.start,
            end: campaigns.end,
            recipients: campaigns.recipients,
            createdAt: campaigns.createdAt,
            attempts: count(calls.id),
            responses: sql<number>`count(${calls.id}) filter (where ${hasResponse})::int`,
          })
          .from(campaigns)
          .innerJoin(surveys, eq(surveys.id, campaigns.surveyId))
          .leftJoin(
            calls,
            and(
              eq(calls.campaignId, campaigns.id),
              eq(calls.surveyId, campaigns.surveyId),
              eq(calls.mode, "phone"),
            ),
          )
          .where(owned(surveyId ?? undefined))
          .groupBy(campaigns.id, surveys.id)
          .orderBy(desc(campaigns.createdAt), desc(campaigns.id))
          .limit(size + 1)
          .offset((page - 1) * size);
        return paged(rows, page, (row) => ({
          ...row,
          title: safeText(row.title),
          name: safeText(row.name),
          status: safeText(row.status),
        }));
      },
    ),
    listResponses: readTool(
      "On Responses, defaults to the visible page and status filter including calls without answers. Other scopes list answered records from page 1. " +
        (includeAnswers
          ? "Answers follow question order with private fields redacted."
          : "Metadata only. Individual answers are disabled."),
      {
        surveyId: scopedSurvey,
        allCampaigns,
        mode,
        page,
      },
      async ({ surveyId = scope.surveyId, mode = scope.mode ?? "phone", page, allCampaigns }) => {
        const visible =
          !allCampaigns && (surveyId ?? undefined) === scope.surveyId && mode === scope.mode
            ? scope.responses
            : undefined;
        const currentPage = page ?? visible?.page ?? 1;
        const perPage = visible ? responsePageSize : 5;
        const rows = await db
          .select({
            ...label,
            createdAt: calls.createdAt,
            finishedAt: calls.finishedAt,
            status: calls.status,
            quality: calls.quality,
            deletedAt: surveys.deletedAt,
            confirmed: sql<boolean>`${calls.confirmedAt} is not null`,
            hasResponse: sql<boolean>`coalesce(${hasResponse}, false)`,
            ...(includeAnswers
              ? { answers: calls.answers, fields: surveys.fields, questions: surveys.questions }
              : {}),
          })
          .from(calls)
          .innerJoin(surveys, connected)
          .where(responseFilter(surveyId, mode, allCampaigns, visible ? "visible" : "answered"))
          .orderBy(desc(calls.createdAt), desc(calls.id))
          .limit(perPage + 1)
          .offset((currentPage - 1) * perPage);
        return {
          mode,
          includeAnswers,
          filter: visible && mode === "phone" ? (visible.filter ?? "all calls") : "answered",
          ...paged(
            rows,
            currentPage,
            ({ fields, questions, answers, deletedAt, ...row }) =>
              deletedAt
                ? { unavailable: "Survey in Trash" }
                : {
                    ...row,
                    title: safeText(row.title),
                    ...(includeAnswers && row.hasResponse && questions
                      ? {
                          answers: toForm({ ...row, fields, questions }).fields.map((field, i) => {
                            const answer = answers?.[i];
                            if (privateAnswer(field)) return hidden;
                            if (!answer) return null;
                            const safe = safeText(answer);
                            return safe.length > 180 ? `${safe.slice(0, 180)}…` : safe;
                          }),
                        }
                      : {}),
                  },
            perPage,
          ),
        };
      },
    ),
    responseSummary: readTool(
      "Summarize all accepted responses to one survey across pages and status filters, with fixed choices and numeric statistics. Set mode practice for tests.",
      {
        surveyId: surveyId.optional(),
        allCampaigns,
        mode,
      },
      async ({ surveyId = scope.surveyId, mode = scope.mode ?? "phone", allCampaigns }) => {
        if (!surveyId) return { error: "Choose a saved survey first." };
        const row = await survey(surveyId);
        if (!row) return missing;
        const fields = toForm(row).fields;
        const metrics: Record<string, SQL<number | null>> = { total: count() };
        // Only code-generated column names. Values and array indexes stay parameterized.
        const questions = fields.map((f, i) => {
          const heading = { number: i + 1, text: safeText(f.text), kind: f.kind };
          if (privateAnswer(f)) return () => ({ ...heading, redacted: true });
          const answer = sql`nullif(btrim((${calls.answers})[${i + 1}::int]),'')`;
          metrics[`n${i}`] = count(answer);
          const fixed = ["yesno", "acknowledge", "single", "dropdown", "rating"].includes(f.kind)
            ? choices(f)
            : [];
          fixed.forEach((option, j) => {
            metrics[`c${i}_${j}`] = sql`count(*) filter (where ${answer}=${option})::int`;
          });
          if (numeric(f.kind)) {
            // Ignore malformed values and long identifiers such as phone numbers.
            const value = sql`case when ${answer} ~ '^-?[0-9]{1,6}([.][0-9]{1,6})?$' then ${answer}::numeric end`;
            metrics[`mean${i}`] = sql`round(avg(${value}),2)::float8`;
            metrics[`valid${i}`] = count(value);
          }
          return (result: Record<string, number | null>) => ({
            ...heading,
            answered: result[`n${i}`],
            ...(fixed.length
              ? {
                  choices: fixed.map((option, j) => ({
                    label: safeText(option),
                    count: result[`c${i}_${j}`],
                  })),
                }
              : {}),
            ...(numeric(f.kind)
              ? { average: result[`mean${i}`], numericCount: result[`valid${i}`] }
              : {}),
          });
        });
        const [result] = await db
          .select(metrics)
          .from(calls)
          .innerJoin(surveys, connected)
          .where(responseFilter(surveyId, mode, allCampaigns));
        if (!result) return missing;
        return {
          surveyId,
          title: safeText(row.title),
          mode,
          total: result.total,
          questions: questions.map((build) => build(result)),
        };
      },
    ),
  };
}
