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
import { validatedProposal } from "../assistant-schema";
import { type Answer, answerError, type Form, field, requiredNow, walk } from "../builder";
import { surveyWarnings } from "../survey-audit";
import { safeText, surveyQuestions } from "./assistant-tools";

export function inspectSurvey(form: Form, from = 1) {
  const result = validatedProposal.safeParse(form);
  return {
    title: safeText(form.title),
    language: form.language,
    ...surveyQuestions(form.fields, from),
    valid: result.success,
    errors: result.error?.issues
      .slice(0, 8)
      .map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    warnings: result.success ? surveyWarnings(result.data) : [],
  };
}

export const examples = z
  .array(
    z.strictObject({
      id: field.shape.id,
      answer: z.union([z.string().max(400), z.array(z.string().max(100)).max(11)]),
    }),
  )
  .max(10);

// Use the same branching and validation as the builder. Report only the path,
// never hidden values, calculated answers or user-supplied validation messages.
export function testSurvey(form: Form, examples: { id: string; answer: Answer }[]) {
  if (!validatedProposal.safeParse(form).success)
    return { error: "Fix the survey before testing it. Use inspectSurvey." };
  const fields = form.fields;
  const sample = new Map(examples.map(({ id, answer }) => [id, answer]));
  if (
    sample.size !== examples.length ||
    examples.some(({ id }) => !fields.some((f) => f.id === id))
  )
    return { error: "Supply each known question ID at most once." };
  const supplied = new Map<string, Answer>();
  for (;;) {
    const { answers, current } = walk(fields, supplied);
    const path = [...answers.keys()];
    if (!current || (!sample.has(current.id) && current.kind !== "note")) {
      return {
        path,
        nextQuestion: current?.id ?? null,
        ended: !current,
        required: current && requiredNow(current, answers, fields),
        unused: [...sample.keys()].filter((id) => !supplied.has(id)),
      };
    }
    const answer = current.kind === "note" ? "" : (sample.get(current.id) ?? "");
    if (answerError(current, answer, answers, fields))
      return {
        path,
        error: `Invalid example for ${current.id}. Check the type, choices, limits and requirements.`,
      };
    supplied.set(current.id, answer);
  }
}
