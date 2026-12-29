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

import { type Form, formSchema } from "../../builder";
import type { Language } from "../../shared";
import { scriptMismatches } from "../../survey-language";
import { useTranslation } from "../Language";
import { readModelResponse } from "../model-response";
import { spokenLabels } from "./labels";

export async function translateSurvey(
  form: Form,
  target: Language,
  signal: AbortSignal,
  onProgress?: (fraction: number) => void,
) {
  const response = await fetch("/api/workspace/demo/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Boli-Stream": "activity" },
    body: JSON.stringify({ form, target }),
    signal,
  }).catch(() => {
    signal.throwIfAborted();
    throw new Error("Could not reach Boli. Try again.");
  });
  return readTranslation(response, form, target, onProgress);
}

export async function readTranslation(
  response: Response,
  form: Form,
  target: Language,
  onProgress?: (fraction: number) => void,
) {
  const data = await readModelResponse(response, ({ progress }) => {
    if (typeof progress === "number" && progress > 0 && progress < 1) onProgress?.(progress);
  }).catch(() => null);
  if (typeof data?.error === "string" && data.error.trim()) throw new Error(data.error);
  if (!response.ok || !data) {
    if (response.status === 401) throw new Error("Sign in to continue.");
    if (response.status === 429)
      throw new Error("Translation limit reached. Try again in a minute.");
    throw new Error("Could not translate this version.");
  }
  const result = formSchema.safeParse(data);
  if (
    !result.success ||
    result.data.language !== target ||
    scriptMismatches(result.data, form).length > 0 ||
    result.data.fields.length !== form.fields.length ||
    result.data.fields.some((f, i) => {
      const original = form.fields[i];
      return (
        f.id !== original?.id ||
        f.kind !== original.kind ||
        f.options.length !== original.options.length
      );
    })
  )
    throw new Error("The translation could not be validated. Your survey is unchanged.");
  return result.data;
}

export function TranslatedSurvey({ source, result }: { source: Form; result: Form }) {
  const t = useTranslation();
  return (
    <article className="translated-survey" dir="auto">
      <h3>{result.title}</h3>
      <ol>
        {result.fields.map((f, index) => {
          const labels = spokenLabels(f, result.language);
          const original = source.fields[index];
          const previous = original && spokenLabels(original, source.language);
          // Names may stay as written. Flag unchanged words for review without
          // blocking a copy or treating a numeric rating as a failed translation.
          const unchanged = labels.some((text, i) => /\p{L}/u.test(text) && text === previous?.[i]);
          return (
            <li key={f.id}>
              {f.section && <small>{f.section}</small>}
              {f.text}
              {[f.hint, f.guidance, f.requiredMessage, f.invalidMessage, ...(f.rows ?? [])].map(
                (v, i) => v && <small key={String(i + 1)}>{v}</small>,
              )}
              {!!labels.length && <div className="translated-choices">{labels.join(" · ")}</div>}
              {unchanged && (
                <small dir="auto" className="translation-warning">
                  {t("Check the translated choices.")}
                </small>
              )}
            </li>
          );
        })}
      </ol>
    </article>
  );
}
