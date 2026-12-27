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
import { type Field, field, formSchema } from "./builder";
import { languages } from "./shared";

export { languageCode, languageFromCode } from "./language";
export const translationInput = z
  .object({ form: formSchema, target: z.enum(languages) })
  .refine((v) => v.form.language !== v.target);
export const turnInput = z.object({
  language: z.enum(languages),
  detected: z.enum(languages).optional(),
  question: field.omit({
    rules: true,
    match: true,
    groups: true,
    routes: true,
    checks: true,
    requiredIf: true,
    sectionIf: true,
    defaultValue: true,
  }),
  transcript: z.string().trim().min(1).max(2000),
});
export const turnOutput = z.object({
  action: z.enum(["answer", "clarify", "repeat", "skip"]),
  answer: z.union([z.string().max(2000), z.array(z.string().max(80)).max(10)]).nullable(),
  reply: z.string().trim().min(1).max(240),
});
export type TurnResult = z.infer<typeof turnOutput>;
export const reportOutput = z.object({
  summary: z.string().trim().min(1).max(1200),
  findings: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(400),
        rows: z.array(z.number().int().positive()).min(1).max(10),
      }),
    )
    .max(5),
  answers: z
    .array(z.array(z.string().max(400).nullable()).max(10))
    .min(1)
    .max(10),
});
export type Report = z.infer<typeof reportOutput>;

// Keep whole question/option boundaries when splitting for Pro's 500-character limit.
export function previewParts(f: Field, labels: string[]) {
  const parts = [f.text];
  for (const label of labels) {
    const last = parts.length - 1;
    const joined = `${parts[last]}\n${label}`;
    if (joined.length <= 500) parts[last] = joined;
    else parts.push(label);
  }
  return parts;
}
