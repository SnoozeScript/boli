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
import { field, formSchema, types } from "./builder";

// Do not silently drop a provider's misspelled condition. In particular, a
// route with no rules left would become an unconditional jump or early exit.
const rule = field.shape.rules
  .unwrap()
  .element.strict()
  .refine(
    (r) =>
      (r.op !== "answered" && r.op !== "empty") ||
      !(r.value || r.values?.length || r.reference || r.upper),
    "Use equals to test an answer value. The answered and empty operators take no value.",
  );
const rules = z.array(rule).max(8);
const group = field.shape.requiredIf
  .unwrap()
  .strict()
  .extend({ rules: rules.min(1) });
const groups = z.array(group).max(4).optional();
const route = field.shape.routes.unwrap().element.strict().extend({ rules, groups });

export const proposedField = field.strict().extend({
  kind: z.enum(Object.keys(types) as (keyof typeof types)[]),
  rules: rules.default([]),
  groups,
  routes: z.array(route).max(10).optional(),
  checks: rules.optional(),
  requiredIf: group.optional(),
  sectionIf: group.optional(),
  calculation: field.shape.calculation.unwrap().strict().optional(),
});
// The builder still owns cross-field checks, valid choices and forward links.
export const validatedProposal = formSchema
  .safeExtend({
    fields: z.array(proposedField).min(1).max(10),
  })
  .strict();
