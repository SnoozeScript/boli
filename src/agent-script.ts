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

import { type Field, mapRules } from "./builder";
import { fixedOptions } from "./language";
import type { Draft } from "./shared";

export function agentQuestions(survey: Draft & { id?: string }) {
  const fields = survey.fields;
  if (
    !fields ||
    fields.every(
      (f) =>
        f.kind === "text" &&
        !f.required &&
        !f.rules.length &&
        !f.groups?.length &&
        !f.routes?.length &&
        !f.checks?.length &&
        !f.requiredIf &&
        !f.sectionIf &&
        !f.hint &&
        !f.guidance &&
        !f.section &&
        !f.defaultValue,
    )
  )
    return survey.questions;
  const slot = (id: string) =>
    id === "@end" ? "end" : `answer_${fields.findIndex((f) => f.id === id) + 1}`;
  return fields.map((f, i) => {
    const mapped = mapRules(f, (r) => ({
      ...r,
      source: slot(r.source),
      reference: r.reference && slot(r.reference),
    }));
    const encode = (r: Field["rules"][number]) => {
      const { source, ...rest } = r;
      return { slot: source, ...rest };
    };
    const group = (g: { rules: Field["rules"]; match: Field["match"] }) => ({
      match: g.match,
      rules: g.rules.map(encode),
    });
    return {
      slot: `answer_${i + 1}`,
      question: f.text,
      type: f.kind,
      required: f.required,
      spokenOptions:
        f.spokenOptions ??
        (survey.language === "English" ? undefined : fixedOptions(f.kind, survey.language)),
      options: f.options.length ? f.options : undefined,
      min: f.min,
      max: f.max,
      step: f.step,
      rows: f.rows,
      other: f.other,
      section: f.section,
      hint: f.hint,
      guidance: f.guidance,
      defaultValue: f.defaultValue,
      requiredMessage: f.requiredMessage,
      invalidMessage: f.invalidMessage,
      calculation: f.calculation && { ...f.calculation, sources: f.calculation.sources.map(slot) },
      sectionIf: mapped.sectionIf && group(mapped.sectionIf),
      requiredIf: mapped.requiredIf && group(mapped.requiredIf),
      checks: mapped.checks?.map(encode),
      checkMatch: f.checkMatch,
      askIf:
        f.rules.length || f.groups?.length
          ? { ...group(mapped), groups: mapped.groups?.map(group) }
          : undefined,
      routes: mapped.routes?.map((r) => ({
        ...group(r),
        groups: r.groups?.map(group),
        to: slot(r.to),
      })),
    };
  });
}
