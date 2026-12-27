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

import { choices, toForm } from "../builder";
import { decimalDigits, fixedOptions } from "../language";
import { type Survey, surveyVersion } from "../shared";
import type { sarvamModels } from "./sarvam-models";
import type { TurnDecision } from "./turns-engine";

type Speech = Pick<ReturnType<typeof sarvamModels>, "translatePrompt">;
export type ResolveSpeech = (
  surveyId: string,
  decision: TurnDecision,
) => Promise<Speech | string | undefined>;

function numbers(text: string) {
  return decimalDigits(text).match(/\d+/g)?.join(" ");
}

// A plain numbered question can use the reviewed text directly. Translate
// combined prompts as a whole so consent, notes and clarifications survive.
export function savedQuestion(survey: Survey, decision: TurnDecision) {
  const number = Number(/^answer_(\d+)$/.exec(decision.slot)?.[1]);
  if (!number || !decision.prompt.startsWith(`Question ${number}. `) || decision.kind === "range")
    return;
  const version = surveyVersion(survey, decision.language);
  if (!version) return;
  const field = toForm(version).fields[number - 1];
  if (!field || field.kind !== decision.kind) return;
  const labels =
    field.spokenOptions ?? fixedOptions(field.kind, version.language) ?? choices(field);
  const prompt = [`${number}. ${field.text}`, field.hint, field.rows?.join(", "), labels.join(", ")]
    .filter(Boolean)
    .join(" ");
  if (numbers(prompt) === numbers(decision.prompt)) return prompt;
}

// Share translations of the same survey wording across a cohort. Never send
// caller speech, answer history, identifiers or canonical routing data to Translate.
export function turnTranslation(resolve: ResolveSpeech) {
  const cache = new Map<string, Promise<string | undefined>>();
  return async (surveyId: string | null, decision: TurnDecision) => {
    const { language, source_language: source, prompt } = decision;
    if (!surveyId || decision.done || source === language || prompt.length > 2000) return decision;

    const key = JSON.stringify([surveyId, source, language, prompt]);
    let work = cache.get(key);
    if (!work) {
      // Bound the added delay. The voice agent can translate the original
      // prompt itself if the text service is slow or unavailable.
      const signal = AbortSignal.timeout(1500);
      const request = async () => {
        const speech = await resolve(surveyId, decision);
        if (!speech || signal.aborted) return;
        if (typeof speech === "string") return speech;
        const text = await speech.translatePrompt(prompt, source, language, signal);
        if (text.trim() && text !== prompt && numbers(text) === numbers(prompt)) return text;
      };
      work = Promise.race([
        request(),
        new Promise<undefined>((done) => {
          signal.addEventListener("abort", () => done(undefined), { once: true });
        }),
      ]).catch(() => undefined);
      if (cache.size >= 256) cache.delete(cache.keys().next().value ?? "");
      cache.set(key, work);
    }
    const text = await work;
    if (!text) {
      if (cache.get(key) === work) cache.delete(key);
      return decision;
    }
    return { ...decision, prompt: text, prompt_language: language };
  };
}
