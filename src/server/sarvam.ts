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

import { z } from "zod";
import { agentQuestions } from "../agent-script";
import {
  type Answer,
  answerError,
  arrayAnswer,
  automatic,
  displayAnswer,
  type Field,
  numeric,
  requiredNow,
  visible,
  walk,
} from "../builder";
import { callOverrides } from "../call-languages";
import type { Survey } from "../shared";
import { DispatchRejected, isDispatchRejection } from "./dispatch-policy";
import { canonicalAnswer } from "./turns-values";

export { agentQuestions };

export const phone = z.string().regex(/^\+[1-9]\d{7,14}$/);
export const settings = z.object({
  PUBLIC_URL: z.url({ protocol: /^https$/ }).refine((url) => new URL(url).origin === url),
  SARVAM_API_KEY: z.string().min(1),
  SARVAM_ORG_ID: z.string().min(1),
  SARVAM_WORKSPACE_ID: z.string().min(1),
  SARVAM_APP_ID: z.string().min(1),
  SARVAM_APP_VERSION: z.coerce.number().int().positive(),
  SARVAM_CONNECTION_ID: z.string().min(1),
  SARVAM_AGENT_PHONE: phone,
});

const agentVariables = z.record(z.string(), z.unknown()).nullish();
export const transcript = z
  .array(
    z.object({
      role: z.string(),
      en_text: z.string().nullish(),
      text: z.string().nullish(),
      original_text: z.string().nullish(),
    }),
  )
  .nullish();
export const resultSchema = z
  .object({
    attempt_id: z.string().min(1).max(256),
    app_id: z.string().max(256).optional(),
    app_version: z.number().int().positive().optional(),
    interaction_id: z.string().max(512).nullish(),
    duration: z.number().min(0).max(86400).nullish(),
    interaction_transcript: transcript,
    status: z.enum(["connected", "no_answer", "busy", "failed"]),
    webhook_config: z.object({ metadata: z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }) }),
    final_agent_variables: agentVariables,
    output_agent_variables: agentVariables,
  })
  .transform(({ output_agent_variables, ...result }) => ({
    ...result,
    final_agent_variables: { ...result.final_agent_variables, ...output_agent_variables },
  }));

// A present extraction is authoritative. Never fill its gaps from legacy
// variables, which can be numbered by spoken turn instead of survey slot.
const answerMap = z.record(z.string().regex(/^answer_([1-9]|10)$/), z.string().max(2000));
// Some analytics exports serialize a flat string map with single quotes.
// Keep the same strict slot and length checks as JSON. Survey validation still applies.
export function parseAnswerMap(raw: unknown, count: number) {
  if (typeof raw === "string" && raw.length > 50000) return;
  const json = parseJsonAnswers(raw, count);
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
        ? parseJsonAnswers(JSON.stringify(values), count)
        : undefined;
  }
}

function parseJsonAnswers(value: unknown, count: number) {
  if (typeof value !== "string") return;
  try {
    const parsed = answerMap.safeParse(JSON.parse(value));
    if (!parsed.success || Object.keys(parsed.data).some((key) => Number(key.slice(7)) > count))
      return;
    return parsed.data;
  } catch {
    return;
  }
}

function populated(value: unknown) {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return !!value.trim() && value.trim() !== "[]";
  return typeof value === "boolean" || typeof value === "number";
}

// Resolve conditions in question order. A hidden answer cannot unlock a later question.
export function collectAnswers(
  survey: { questions: string[]; fields: Field[] | null },
  variables: Record<string, unknown> | null | undefined,
) {
  const fields = survey.fields;
  if (variables && Object.hasOwn(variables, "survey_answers")) {
    variables = parseAnswerMap(variables.survey_answers, survey.questions.length);
    if (!variables || !Object.values(variables).some(populated))
      return survey.questions.map(() => null);
  }
  const read = (i: number) => {
    const raw = variables?.[`answer_${i + 1}`];
    const kind = fields?.[i]?.kind;
    if (kind === "yesno" && typeof raw === "boolean") return raw ? "Yes" : "No";
    if (kind && numeric(kind) && typeof raw === "number" && Number.isFinite(raw))
      return String(raw);
    if (
      kind &&
      arrayAnswer(kind) &&
      Array.isArray(raw) &&
      raw.length <= 11 &&
      raw.every((v) => typeof v === "string" || (kind === "score" && typeof v === "number"))
    )
      return JSON.stringify(raw.map(String));
    return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 2000) : "";
  };
  if (!fields) return survey.questions.map((_, i) => read(i) || null);
  const provided = new Map<string, Answer>();
  for (let i = 0; i < fields.length; i++) {
    const { current: f, answers } = walk(fields, provided);
    if (!f) break;
    const raw = read(fields.indexOf(f));
    const candidate = canonicalAnswer(f, raw);
    if (f.participation && candidate !== "Yes") return survey.questions.map(() => null);
    const invalid = answerError(f, candidate, answers, fields);
    if (invalid && requiredNow(f, answers, fields)) break;
    provided.set(f.id, f.kind === "note" || invalid ? "" : candidate);
  }
  const { answers } = walk(fields, provided);
  // An explicit end followed by more extracted answers indicates a possible
  // slot shift. Keep the earlier prefix, but never infer a refusal or re-route.
  const end = fields.findIndex(
    (f) =>
      answers.has(f.id) &&
      f.routes?.find((route) => visible(route, answers, fields))?.to === "@end",
  );
  const terminal = fields[end];
  if (
    terminal &&
    fields.some(
      (f, i) =>
        i > end &&
        f.kind !== "note" &&
        !automatic(f.kind) &&
        populated(variables?.[`answer_${i + 1}`]),
    )
  ) {
    answers.delete(terminal.id);
  }
  return fields.map((f) =>
    f.participation ? null : displayAnswer(f, answers.get(f.id) ?? "") || null,
  );
}

export type Dial = (
  survey: Survey,
  recipient: string,
  token: string,
  runId?: string,
) => Promise<string>;
export function sarvam(env: NodeJS.ProcessEnv, request: typeof fetch = fetch): Dial | undefined {
  if (env.LIVE_CALLS !== "true") return;
  const config = settings.parse(env);
  const org = encodeURIComponent(config.SARVAM_ORG_ID);
  const workspace = encodeURIComponent(config.SARVAM_WORKSPACE_ID);
  return async (survey, recipient, token, runId) => {
    const response = await request(
      `https://apps.sarvam.ai/api/outbounds/v1/orgs/${org}/workspaces/${workspace}/outbounds`,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: { "Content-Type": "application/json", "X-API-Key": config.SARVAM_API_KEY },
        body: JSON.stringify({
          app_config: {
            app_id: config.SARVAM_APP_ID,
            app_version: config.SARVAM_APP_VERSION,
            connection_config: {
              connection_id: config.SARVAM_CONNECTION_ID,
              agent_phone_number: config.SARVAM_AGENT_PHONE,
            },
            app_overrides: callOverrides(survey.language),
            agent_variables: {
              ...(runId && env.SARVAM_TURN_TOOLS === "true" ? { boli_run_id: runId } : {}),
              survey_title: survey.title,
              survey_questions: JSON.stringify(agentQuestions(survey)),
            },
          },
          user_config: { user_phone_number: recipient },
          webhook_config: { url: `${config.PUBLIC_URL}/api/sarvam/result`, metadata: { token } },
        }),
      },
    );
    if (isDispatchRejection(response.status)) throw new DispatchRejected();
    if (!response.ok) throw new Error("Sarvam request unsuccessful");
    return z.object({ attempt_id: z.string().min(1) }).parse(await response.json()).attempt_id;
  };
}
