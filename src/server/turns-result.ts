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

import {
  type Answer,
  answerError,
  arrayAnswer,
  automatic,
  canAskParticipation,
  displayAnswer,
  type Field,
  type Form,
  numeric,
  requiredNow,
  toForm,
  walk,
} from "../builder";
import type { Draft, Language } from "../shared";
import { parseAnswerMap } from "./sarvam";
import type { TurnState } from "./turns-engine";
import { canonicalAnswer } from "./turns-values";

type Variables = Record<string, unknown> | null | undefined;
export type TurnResult = {
  answers: (string | null)[];
  participation: TurnState["participation"];
  quality: "empty" | "review" | "consent_only" | "declined" | "withdrawn" | "partial" | "complete";
  language: Language;
  optOut: boolean;
};

function blank(form: Form, state?: TurnState): TurnResult {
  return {
    answers: form.fields.map(() => null),
    participation: state?.participation ?? "pending",
    quality: "empty",
    language: state?.language ?? form.language,
    optOut: state?.optOut ?? false,
  };
}

function substantive(field: Field) {
  return !field.participation && !automatic(field.kind) && field.kind !== "note";
}

function answerText(f: Field, raw: unknown): Answer | undefined {
  if (typeof raw === "string") {
    const answer = canonicalAnswer(f, raw);
    // Older extractors sometimes append a duration unit. Only strip a single
    // matching unit when the question explicitly requests that exact measure.
    // Never convert units or extract a number from a sentence or range.
    if (typeof answer === "string" && ["integer", "number", "decimal"].includes(f.kind)) {
      const duration = /^(-?\d+(?:\.\d+)?)\s+(second|minute|hour|day|week|month|year)s?$/i.exec(
        answer,
      );
      if (duration) {
        const question = f.text.toLowerCase();
        const units = question.match(/\b(?:second|minute|hour|day|week|month|year)s?\b/g);
        const requested = /\bhow many (\w+)\b/.exec(question)?.[1];
        if (units?.length === 1 && requested === `${duration[2]?.toLowerCase()}s`)
          return duration[1];
      }
    }
    return answer;
  }
  if (f.kind === "yesno" && typeof raw === "boolean") return raw ? "Yes" : "No";
  if (numeric(f.kind) && typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  if (
    arrayAnswer(f.kind) &&
    Array.isArray(raw) &&
    raw.length <= 11 &&
    raw.every((v) => typeof v === "string" || (f.kind === "score" && typeof v === "number"))
  )
    return canonicalAnswer(f, raw.map(String));
}

function extraction(form: Form, variables: Variables) {
  if (!variables) return;
  if (Object.hasOwn(variables, "survey_answers"))
    return parseAnswerMap(variables.survey_answers, form.fields.length) ?? null;
  if (Object.keys(variables).some((k) => /^answer_\d+$/.test(k))) return variables;
}

function present(raw: unknown) {
  if (raw == null) return false;
  if (typeof raw === "string") return !!raw.trim() && raw.trim() !== "[]";
  return !Array.isArray(raw) || raw.length > 0;
}

// Legacy callbacks have no independent tool trace. Keep their original slot order,
// but withhold answers from contradictory branches or past invalid required gates.
export function classifyAnswers(
  survey: Draft,
  variables?: Variables,
  participationFieldId?: string | null,
  onIssue?: (message: string) => void,
): TurnResult {
  const form = toForm(survey);
  const result = blank(form);
  if (participationFieldId) {
    const first = form.fields[0];
    if (!first || first.id !== participationFieldId || !canAskParticipation(first))
      return { ...result, quality: "review" };
    form.fields = form.fields.with(0, { ...first, participation: true });
  }
  const slots = extraction(form, variables);
  if (slots === undefined) return result;
  const review = (): TurnResult => ({ ...result, quality: "review" });
  if (!slots) return review();
  const { fields } = form;
  const raw = fields.map((_, i) => slots[`answer_${i + 1}`]);
  if (!raw.some(present)) return result;
  const first = fields[0];
  if (first?.participation) {
    const permission = answerText(first, raw[0]);
    if (permission === "No") return { ...result, participation: "declined", quality: "declined" };
    if (permission !== "Yes") return review();
    result.participation = "agreed";
  }
  const provided = new Map<string, Answer>();
  let partial = false;
  for (const [i, field] of fields.entries()) {
    const { current, answers } = walk(fields, provided);
    const supplied = present(raw[i]);
    if (current !== field) {
      if (supplied && substantive(field)) {
        onIssue?.(
          `Q${i + 1} was skipped based on earlier answers. Clear it or correct the earlier answers.`,
        );
        return review();
      }
      continue;
    }
    if (field.kind === "note") {
      provided.set(field.id, "");
      continue;
    }
    if (!supplied) {
      if (requiredNow(field, answers, fields) && raw.slice(i + 1).some(present)) {
        onIssue?.(`Q${i + 1} is required before later answers can be counted.`);
        return review();
      }
      partial = true;
      provided.set(field.id, "");
      continue;
    }
    const answer = answerText(field, raw[i]);
    const issue =
      answer === undefined
        ? "Check the answer format."
        : answerError(field, answer, answers, fields);
    if (answer === undefined || issue) {
      onIssue?.(`Q${i + 1} · ${issue}`);
      return review();
    }
    provided.set(field.id, answer);
  }
  const { answers } = walk(fields, provided);
  const saved = fields.map((f) =>
    f.participation ? null : displayAnswer(f, answers.get(f.id) ?? "") || null,
  );
  if (!fields.some((f, i) => substantive(f) && saved[i]))
    return { ...result, quality: result.participation === "agreed" ? "consent_only" : "empty" };
  return { ...result, quality: partial ? "partial" : "complete", answers: saved };
}

// The provider may attest to the recorded turns, never fill a missed transition.
// Compare typed values before rendering lists and grids as human-readable answers.
export function turnResult(form: Form, state: TurnState, variables?: Variables): TurnResult {
  const result = blank(form, state);
  if (state.participation === "declined" || state.participation === "withdrawn")
    return { ...result, quality: state.participation };
  const slots = extraction(form, variables);
  const review = (): TurnResult => ({ ...result, quality: "review" });
  if (slots === null) return review();
  const { current, answers } = walk(form.fields, new Map(state.entries));
  if (slots) {
    for (const [i, field] of form.fields.entries()) {
      const raw = slots[`answer_${i + 1}`];
      if (field.participation && !present(raw)) continue;
      if (!substantive(field) && !field.participation) continue;
      const verified = answers.get(field.id);
      if (!present(raw)) {
        if (verified?.length) return review();
        continue;
      }
      if (!verified?.length) return review();
      const candidate = answerText(field, raw);
      if (JSON.stringify(candidate) !== JSON.stringify(verified)) return review();
    }
  }
  if (state.participation !== "agreed") return result;
  const saved = form.fields.map((field) =>
    substantive(field) ? displayAnswer(field, answers.get(field.id) ?? "") || null : null,
  );
  if (!saved.some(Boolean)) return { ...result, quality: "consent_only" };
  return { ...result, quality: current ? "partial" : "complete", answers: saved };
}
