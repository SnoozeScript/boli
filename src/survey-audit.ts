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

// Conservative reachability: a conditional field can also be skipped, and
// conditional routes may not match. Only flag paths that cannot be reached.
export function surveyWarnings({ fields }: Form) {
  const warnings: string[] = [];
  const reachable = new Set([fields[0]?.id]);
  const wording = new Map<string, number>();
  let collects = false;
  for (const [i, field] of fields.entries()) {
    const question = `Q${i + 1}`;
    if (!reachable.has(field.id)) {
      warnings.push(`${question} cannot be reached. Check earlier jumps and end routes.`);
      continue;
    }
    const routes = field.routes ?? [];
    for (const route of routes) reachable.add(route.to);
    const fallback = routes.some((route) => !route.rules.length && !route.groups?.length);
    if (!fallback || field.rules.length || field.groups?.length || field.sectionIf)
      reachable.add(fields[i + 1]?.id);
    if (automatic(field.kind) || field.kind === "note" || field.participation) continue;
    collects = true;
    const text = field.text.trim().toLowerCase();
    if (wording.has(text))
      warnings.push(`${question} repeats Q${wording.get(text)}. Check whether both are needed.`);
    else wording.set(text, i + 1);
    if (text.length > 180)
      warnings.push(`${question} may be hard to follow by phone. Try shorter wording.`);
    if (field.options.length > 5)
      warnings.push(`${question} has more than five choices. Consider a shorter spoken list.`);
    if (field.required && field.requiredIf)
      warnings.push(
        `${question} is always required when shown. The conditional requirement has no effect.`,
      );
  }
  if (!collects)
    warnings.push("Include a reachable question that collects an answer beyond participation.");
  return warnings;
}
