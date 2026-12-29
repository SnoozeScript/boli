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

import { automatic, type Form } from "./builder";
import { nativeName } from "./language";
import { languages } from "./shared";

// Only interpret a language directive, never a bare mention in survey content.
export function requestedSurveyLanguage(prompt: string) {
  const text = prompt.trim().replace(/\b(?:telgu|telegu)\b/gi, "Telugu");
  const matches = languages.filter((language) => {
    if (language === "Telugu" && /తెలుగులో/u.test(text)) return true;
    const name = `(?:${language}|${nativeName(language)})`;
    return new RegExp(
      `^(?:${name})[.!?]*$|\\b(?:in|into|to|using|language\\s*[:=])\\s+${name}(?=$|[.!?,\\s])|(?:^|\\s)${name}\\s+(?:survey|questions?|version)\\b`,
      "iu",
    ).test(text);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

// Only bypass generation for standalone requests to translate the entire survey.
export function translationOnly(prompt: string) {
  return /^(?:please\s+)?(?:translate|convert|do|make)(?:\s+(?:this|it|the|my|whole|entire|survey|questions|form|all))*\s+(?:to|into|in)\s+[\p{L}\p{M}]+[.!?]*$/iu.test(
    prompt.trim(),
  );
}

const scripts = [
  /\p{Script=Latin}/u,
  /\p{Script=Devanagari}/u,
  /\p{Script=Telugu}/u,
  /\p{Script=Kannada}/u,
  /\p{Script=Tamil}/u,
  /\p{Script=Malayalam}/u,
  /\p{Script=Bengali}/u,
  /\p{Script=Gujarati}/u,
  /\p{Script=Gurmukhi}/u,
  /\p{Script=Oriya}/u,
  /\p{Script=Arabic}/u,
  /\p{Script=Meetei_Mayek}/u,
  /\p{Script=Ol_Chiki}/u,
];

// This checks script, not fluency. Allow names and abbreviations alongside
// native wording, and don't block unrelated edits to legacy manual content.
export function scriptMismatches(draft: Form, source?: Form) {
  const expected = scripts.find((script) => script.test(nativeName(draft.language)));
  if (!expected) return [];
  function wrong(value: string, label = false) {
    if (label && /^[A-Z0-9 .+/-]+$/.test(value)) return false;
    const letters = value.match(/\p{L}/gu) ?? [];
    return letters.filter((letter) => expected?.test(letter)).length * 2 < letters.length;
  }
  return draft.fields.flatMap((field, index) => {
    if (automatic(field.kind)) return [];
    const before = source?.fields.find((item) => item.id === field.id);
    const mismatch =
      ((source?.language !== draft.language || field.text !== before?.text) && wrong(field.text)) ||
      field.options.some((value) => !before?.options.includes(value) && wrong(value, true));
    return mismatch ? [index + 1] : [];
  });
}

export function wordingError(draft: Form, source?: Form) {
  const [question] = scriptMismatches(draft, source);
  if (question)
    return `Write question ${question} and its choices in ${draft.language} using its native script. Use Translate for another language.`;
}
