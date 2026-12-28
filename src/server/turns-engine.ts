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
import {
  type Answer,
  answerError,
  canAskParticipation,
  choices,
  type Field,
  type Form,
  formSchema,
  references,
  requiredNow,
  toForm,
  visible,
  walk,
} from "../builder";
import { fixedOptions } from "../language";
import { type Draft, hasCalling, type Language } from "../shared";
import { binary, callingLanguage, canonicalAnswer } from "./turns-values";

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((s) => s || undefined);
export const toolInput = z.strictObject({
  boli_run_id: z.uuid(),
  interaction_id: z.string().trim().min(1).max(256),
  action: z.enum([
    "start",
    "language",
    "answer",
    "skip",
    "correct",
    "repeat",
    "decline",
    "withdraw",
    "stop",
    "opt_out",
  ]),
  revision: z
    .union([
      z.number().int().nonnegative(),
      z
        .string()
        .trim()
        .regex(/^\d{0,9}$/),
    ])
    .nullish()
    .transform((value) => (value == null || value === "" ? undefined : Number(value))),
  slot: optional(64),
  value: optional(2000),
  language: optional(40),
});
export type TurnInput = z.input<typeof toolInput>;
export type TurnState = {
  revision: number;
  language: Language;
  selected: boolean;
  participation: "pending" | "agreed" | "declined" | "withdrawn";
  optOut: boolean;
  entries: [string, Answer][];
};
export type TurnDecision = {
  revision: number;
  slot: string;
  language: Language;
  source_language: Language;
  prompt: string;
  done: boolean;
  kind: Field["kind"] | "language" | "permission" | "end";
  options: string[];
  required: boolean;
  outcome: "ask" | "repeat" | "stale" | "clarify" | "complete" | "declined" | "withdrawn";
};
export function pinForm(survey: Draft, participationFieldId?: string | null) {
  const form = toForm(survey);
  if (!hasCalling(form.language)) throw new Error("Unsupported calling language");
  if (participationFieldId) {
    const first = form.fields[0];
    if (!first || first.id !== participationFieldId || !canAskParticipation(first))
      throw new Error("Check the permission question");
    form.fields = form.fields.with(0, { ...first, participation: true });
  }
  return formSchema.parse(form);
}

export function initialTurn(form: Form): TurnState {
  return {
    revision: 0,
    language: form.language,
    selected: false,
    participation: "pending",
    optOut: false,
    entries: [],
  };
}

const slotOf = (form: Form, field: Field) => `answer_${form.fields.indexOf(field) + 1}`;
const stopped = (state: TurnState) =>
  state.participation === "declined" || state.participation === "withdrawn";

// Rebuild the eligible prefix from stable field IDs after every edit. If a correction
// opens a new question, an independent later answer can survive until we reach it.
function replay(form: Form, entries: Map<string, Answer>) {
  const fields = form.fields;
  const kept = new Map<string, Answer>();
  const notes: string[] = [];
  for (;;) {
    const { current, answers } = walk(fields, kept);
    if (!current) return { kept, notes };
    if (current.kind === "note") {
      if (!entries.has(current.id)) notes.push(current.text);
      kept.set(current.id, "");
      continue;
    }
    const value = entries.get(current.id);
    if (value !== undefined && !answerError(current, value, answers, fields)) {
      kept.set(current.id, value);
      continue;
    }
    if (!current.routes?.length) {
      for (const after of fields.slice(fields.indexOf(current) + 1)) {
        const cached = entries.get(after.id);
        if (
          cached !== undefined &&
          [...references(after)].every((id) => answers.has(id)) &&
          visible(after, answers, fields) &&
          !answerError(after, cached, answers, fields)
        ) {
          kept.set(after.id, cached);
        }
        if (after.routes?.length) break;
      }
    }
    return { kept, notes };
  }
}

function question(form: Form, state: TurnState, notes: string[] = []): TurnDecision {
  // For a saved Kannada version, there is no translation pass before speech.
  const kannada = form.language === "Kannada" && state.language === "Kannada";
  const base = {
    revision: state.revision,
    language: state.language,
    source_language: form.language,
    options: [] as string[],
    required: false,
    done: false,
    outcome: "ask" as const,
  };
  if (state.participation === "declined" || state.participation === "withdrawn")
    return {
      ...base,
      done: true,
      kind: "end",
      slot: "",
      outcome: state.participation,
      prompt:
        state.language === "Kannada"
          ? "ಧನ್ಯವಾದಗಳು. ಈಗ ಕರೆ ಮುಗಿಸುತ್ತೇವೆ."
          : "Thank you. We’ll end the call now.",
    };
  if (!state.selected)
    return {
      ...base,
      kind: "language",
      slot: "language",
      required: true,
      prompt: kannada
        ? "ನಿಮಗೆ ಯಾವ ಭಾಷೆಯಲ್ಲಿ ಮಾತನಾಡಲು ಅನುಕೂಲವಾಗುತ್ತದೆ?"
        : "Which language are you most comfortable speaking?",
    };
  const consent = state.participation === "pending";
  const intro = kannada
    ? `ಈ ಸಮೀಕ್ಷೆಯ ವಿಷಯ ${form.title}. ಭಾಗವಹಿಸುವುದು ನಿಮ್ಮ ಇಚ್ಛೆಗೆ ಬಿಟ್ಟದ್ದು. ನಿಮ್ಮ ಉತ್ತರಗಳನ್ನು ಉಳಿಸಲಾಗುತ್ತದೆ.`
    : `This survey is about ${form.title}. Taking part is optional. Your answers will be saved.`;
  if (consent && !form.fields[0]?.participation)
    return {
      ...base,
      kind: "permission",
      slot: "permission",
      required: true,
      options: ["Yes", "No"],
      prompt: kannada ? `${intro} ನಾವು ಮುಂದುವರಿಯಬಹುದೇ?` : `${intro} May we continue?`,
    };
  const { current, answers } = walk(form.fields, new Map(state.entries));
  if (!current)
    return {
      ...base,
      done: true,
      kind: "end",
      slot: "",
      outcome: "complete",
      prompt: [...notes, state.language === "Kannada" ? "ಧನ್ಯವಾದಗಳು." : "Thank you."].join(" "),
    };
  const number = form.fields.indexOf(current) + 1;
  const options = choices(current);
  const prompt = [
    ...notes,
    consent ? intro : "",
    `${kannada ? "ಪ್ರಶ್ನೆ" : "Question"} ${number}. ${current.text}`,
    current.hint,
    current.rows?.join(", "),
    (
      (state.language === form.language && current.spokenOptions) ||
      fixedOptions(current.kind, state.language) ||
      options
    ).join(", "),
    current.kind === "range"
      ? kannada
        ? `${current.min} ರಿಂದ ${current.max} ರವರೆಗೆ, ಪ್ರತಿ ಹಂತಕ್ಕೆ ${current.step}.`
        : `From ${current.min} to ${current.max} in steps of ${current.step}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    ...base,
    kind: current.kind,
    slot: slotOf(form, current),
    options,
    required: consent || requiredNow(current, answers, form.fields),
    prompt,
  };
}

export function stopping(action: TurnInput["action"]) {
  return action === "withdraw" || action === "stop" || action === "decline" || action === "opt_out";
}

export function advance(form: Form, state: TurnState, input: TurnInput) {
  const { action, revision, slot, value, language: hint } = toolInput.parse(input);
  const active = question(form, state);
  function commit(patch: Partial<TurnState>, notes?: string[]) {
    const next = { ...state, ...patch, revision: state.revision + 1 };
    return { state: next, decision: question(form, next, notes) };
  }
  function hold(outcome: "repeat" | "stale") {
    const decision: TurnDecision = { ...active, outcome: active.done ? active.outcome : outcome };
    return { state, decision };
  }
  function clarify(reason: string) {
    if (active.done) return hold("repeat");
    if (form.language === "Kannada" && state.language === "Kannada") {
      const retries: Record<string, string> = {
        "Please choose a supported language.": "ದಯವಿಟ್ಟು ಲಭ್ಯವಿರುವ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆ ಮಾಡಿ.",
        "Please answer yes or no.": "ದಯವಿಟ್ಟು ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎಂದು ಉತ್ತರಿಸಿ.",
        "Choose a listed answer.": "ದಯವಿಟ್ಟು ನೀಡಿರುವ ಆಯ್ಕೆಗಳಲ್ಲಿ ಒಂದನ್ನು ಆರಿಸಿ.",
        "Enter a number.": "ದಯವಿಟ್ಟು ಸಂಖ್ಯೆಯನ್ನು ಹೇಳಿ.",
        "Please answer this question.": "ದಯವಿಟ್ಟು ಈ ಪ್ರಶ್ನೆಗೆ ಉತ್ತರಿಸಿ.",
      };
      reason =
        retries[reason] ?? (/\p{Script=Kannada}/u.test(reason) ? reason : "ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಉತ್ತರಿಸಿ.");
    }
    const decision: TurnDecision = {
      ...active,
      outcome: "clarify",
      prompt: `${reason} ${active.prompt}`,
    };
    return { state, decision };
  }
  function stop() {
    const optOut = state.optOut || action === "opt_out";
    if (stopped(state) && optOut === state.optOut) return hold("repeat");
    return commit({
      participation:
        state.participation === "agreed" ||
        state.participation === "withdrawn" ||
        action === "withdraw"
          ? "withdrawn"
          : "declined",
      entries: [],
      optOut,
    });
  }
  // Withdrawal wins even if a preceding answer or callback arrived out of order.
  if (stopping(action)) return stop();
  if (stopped(state) || action === "start" || action === "repeat") return hold("repeat");
  if (active.done && action !== "correct") return hold("repeat");
  const choosing =
    !state.selected && (action === "language" || (action === "answer" && slot === "language"));
  if (revision !== state.revision && !(choosing && revision === undefined)) return hold("stale");
  // Only an explicit language choice may change the interview language.
  if (action === "language" || choosing) {
    if (slot && slot !== active.slot) return hold("stale");
    const selected = callingLanguage(value ?? "") ?? callingLanguage(hint ?? "");
    if (!selected) return clarify("Please choose a supported language.");
    if (state.selected && selected === state.language) return hold("repeat");
    return commit({ selected: true, language: selected });
  }
  if (!state.selected || !slot || (action !== "correct" && slot !== active.slot))
    return hold("stale");
  const fields = form.fields;
  const entries = new Map(state.entries);
  const field = fields.find((f) => slotOf(form, f) === slot);
  const permission = slot === "permission" || field?.participation;
  if (permission) {
    const response = value && binary(value, field);
    if (response === "No") return stop();
    if (action === "correct" || state.participation !== "pending") return hold("stale");
    if (action !== "answer" || response !== "Yes") return clarify("Please answer yes or no.");
    if (field) entries.set(field.id, "Yes");
    const { kept, notes } = replay(form, entries);
    return commit({ participation: "agreed", entries: [...kept] }, notes);
  }
  if (!field || state.participation !== "agreed") return hold("stale");
  if (action === "correct" && (!entries.has(field.id) || field.kind === "note"))
    return hold("stale");
  const prefix = new Map(entries);
  prefix.delete(field.id);
  const { current, answers } = walk(fields, prefix);
  if (current !== field) return hold("stale");
  const candidate = action === "skip" ? "" : canonicalAnswer(field, value ?? "");
  if (action !== "skip" && !candidate.length) return clarify("Could you repeat that?");
  const error = answerError(field, candidate, answers, fields);
  if (error) return clarify(error);
  entries.set(field.id, candidate);
  const { kept, notes } = replay(form, entries);
  return commit({ entries: [...kept] }, notes);
}
