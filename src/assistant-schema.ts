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
