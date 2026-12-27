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

import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  choices,
  countOp,
  type Form,
  formSchema,
  hasValue,
  mapRules,
  multiValue,
} from "../builder";
import { hasVoice, type Language } from "../shared";
import { languageCode } from "../voice-survey";

const translated = z.object({ translated_text: z.string().trim().min(1) });

// Use the same model preference for prepared surveys and spoken questions.
// Mayura accepts up to 1,000 characters and supports a smaller language set.
export async function translateText(
  input: string,
  source: Language,
  target: Language,
  translate: (body: object) => Promise<unknown>,
  model = "auto",
) {
  if (source === target) return input;
  const mayura = model === "auto" && hasVoice(source) && hasVoice(target) && input.length <= 1000;
  const response = await translate({
    input,
    source_language_code: languageCode(source),
    target_language_code: languageCode(target),
    model: mayura ? "mayura:v1" : "sarvam-translate:v1",
    mode: "formal",
    ...(mayura && target !== "English" ? { output_script: "fully-native" } : {}),
  });
  return translated.parse(response).translated_text;
}

function translationFields(form: Form, target: Language) {
  const sources = new Map(form.fields.map((f) => [f.id, f]));
  function translatedRule(id: string) {
    const kind = sources.get(id)?.kind;
    return (
      kind && ["text", "long", "single", "multiple", "dropdown", "rank", "matrix"].includes(kind)
    );
  }
  function rewrite(f: Form["fields"][number], lookup: (text: string) => string) {
    return mapRules(
      {
        ...f,
        text: lookup(f.text),
        options: f.options.map(lookup),
        spokenOptions: ["yesno", "acknowledge"].includes(f.kind)
          ? target === "English"
            ? undefined
            : (f.spokenOptions ?? choices(f)).map(lookup)
          : undefined,
        rows: f.rows?.map(lookup),
        section: f.section && lookup(f.section),
        hint: f.hint && lookup(f.hint),
        guidance: f.guidance && lookup(f.guidance),
        invalidMessage: f.invalidMessage && lookup(f.invalidMessage),
        requiredMessage: f.requiredMessage && lookup(f.requiredMessage),
        defaultValue:
          f.defaultValue && translatedRule(f.id) ? lookup(f.defaultValue) : f.defaultValue,
      },
      (r) =>
        hasValue(r.op) && translatedRule(r.source) && !r.reference && !countOp(r.op)
          ? { ...r, value: multiValue(r.op) ? "" : lookup(r.value), values: r.values?.map(lookup) }
          : r,
    );
  }
  return rewrite;
}

// Mask only what the translator can change. Keep IDs, question order, branching,
// validation and participation aligned for every response on this survey.
export function sameStructure(source: Form, version: Form) {
  function structure(form: Form) {
    const rewrite = translationFields(form, "English");
    return form.fields.map((field) => rewrite(field, () => "#"));
  }
  return isDeepStrictEqual(structure(source), structure(version));
}

export async function translateForm(
  form: Form,
  target: Language,
  translate: (body: object) => Promise<unknown>,
  model = "auto",
  progress?: (fraction: number) => void,
) {
  const fixedLabels = new Set<string>();
  const terms = new Set<string>([form.title]);
  const rewrite = translationFields(form, target);
  for (const f of form.fields) {
    if (["yesno", "acknowledge"].includes(f.kind) && !f.spokenOptions)
      for (const option of choices(f)) fixedLabels.add(option);
    rewrite(f, (text) => {
      terms.add(text);
      return text;
    });
  }
  const translatedTerms = new Map<string, string>();
  const queue = [...terms];
  // Bound parallelism and preserve option identity even when translations vary by context.
  while (queue.length) {
    await Promise.all(
      queue.splice(0, 4).map(async (input) => {
        const source = fixedLabels.has(input) ? "English" : form.language;
        translatedTerms.set(input, await translateText(input, source, target, translate, model));
        // Only the validated form counts as a completed language.
        if (translatedTerms.size < terms.size) progress?.(translatedTerms.size / terms.size);
      }),
    );
  }
  const lookup = (text: string) => translatedTerms.get(text) ?? text;
  return formSchema.parse({
    title: lookup(form.title),
    language: target,
    fields: form.fields.map((f) => rewrite(f, lookup)),
  });
}
