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

import { type Answer, arrayAnswer, choices, type Field, numeric, temporal } from "../builder";
import { decimalDigits, languageDetails, languageFromCode, nativeName } from "../language";
import { callingLanguages, type Language, templateLanguages } from "../shared";

function clean(text: string) {
  return text
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[.!।]+$/u, "")
    .trim();
}

export function callingLanguage(text: string): Language | undefined {
  const name = clean(text);
  const code = languageFromCode(name);
  return callingLanguages.find(
    (l) => code === l || clean(l) === name || clean(nativeName(l)) === name,
  );
}

// Only use scripts that identify one supported calling language. Latin can be
// transliterated speech, and Devanagari and Bengali are shared across languages.
const scripts: [RegExp, Language][] = [
  [/^\p{Script=Tamil}+$/u, "Tamil"],
  [/^\p{Script=Telugu}+$/u, "Telugu"],
  [/^\p{Script=Gujarati}+$/u, "Gujarati"],
  [/^\p{Script=Kannada}+$/u, "Kannada"],
  [/^\p{Script=Malayalam}+$/u, "Malayalam"],
  [/^\p{Script=Gurmukhi}+$/u, "Punjabi"],
  [/^\p{Script=Oriya}+$/u, "Odia"],
];

export function answerLanguage(hint?: string, value?: string, field?: Field): Language | undefined {
  const detected = hint && callingLanguage(hint);
  if (detected) return detected;
  if (!value || (field && arrayAnswer(field.kind))) return;
  // A name, a few words in another language or a repeated option isn't enough.
  const words = value.normalize("NFC").match(/\p{L}[\p{L}\p{M}]*/gu);
  if (!words || words.length < 4) return;
  const letters = words.join("").replace(/\p{M}/gu, "");
  if (letters.length < 12) return;
  if (
    field &&
    [...choices(field), ...(field.spokenOptions ?? [])].some((s) => clean(s) === clean(value))
  )
    return;
  return scripts.find(([script]) => script.test(letters))?.[1];
}

// Only accept unambiguous replies. A greeting, language name or silence never agrees.
export function binary(value: string, field?: Field) {
  const v = clean(value)
    .replace(/[’‘]/gu, "'")
    .replace(/[,،\s]+/gu, " ");
  if (!v) return;
  if (
    /^(?:no|no thanks|no thank you|nahi|नही|नहीं|(?:no )?i (?:do not|don't) (?:consent|agree|want to participate)|i decline)$/u.test(
      v,
    )
  )
    return "No";
  if (/^(?:yes|yes please|yes i do|(?:yes )?i (?:consent|agree)|haan|हां)$/u.test(v)) return "Yes";
  // Continue to recognize replies from older calls, especially a refusal.
  for (const language of templateLanguages) {
    const [, yes, no] = languageDetails[language];
    if (clean(yes) === v) return "Yes";
    if (clean(no) === v) return "No";
  }
  if (field?.spokenOptions) {
    const i = field.spokenOptions.findIndex((s) => clean(s) === v);
    if (i >= 0) return i === 0 ? "Yes" : "No";
  }
}

export function canonicalAnswer(f: Field, raw: Answer): Answer {
  const options = choices(f);
  function scalar(s: string) {
    const text = s.trim();
    if (!text) return "";
    if (f.kind === "yesno") return binary(text, f) ?? text;
    if (
      f.kind === "acknowledge" &&
      (binary(text) === "Yes" ||
        templateLanguages.some((l) => clean(languageDetails[l][3]) === clean(text)))
    )
      return "Acknowledged";
    if (numeric(f.kind) || f.kind === "score" || temporal(f.kind) || f.kind === "phone")
      return decimalDigits(f.kind === "percentage" ? text.replace(/\s*%$/, "") : text);
    if (options.length) {
      const label = text.normalize("NFC").toLowerCase();
      const i = (f.spokenOptions ?? options).findIndex(
        (s) => s.normalize("NFC").toLowerCase() === label,
      );
      if (i >= 0) return options[i] ?? text;
    }
    return text;
  }
  if (Array.isArray(raw)) return raw.map(scalar);
  if (!arrayAnswer(f.kind) || !raw.trim()) return scalar(raw);
  try {
    const values: unknown = JSON.parse(raw);
    if (Array.isArray(values) && values.every((s) => typeof s === "string"))
      return values.map(scalar);
  } catch {
    // A single exact choice can be submitted without a JSON array.
  }
  return [scalar(raw)];
}
