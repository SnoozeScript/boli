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
import { type Draft, languages } from "./shared";

export const types = {
  text: "Short answer",
  long: "Long answer",
  email: "Email",
  phone: "Phone",
  url: "Website",
  yesno: "Yes / No",
  single: "Single choice",
  multiple: "Multiple choice",
  dropdown: "Dropdown",
  rank: "Rank",
  matrix: "Matrix",
  score: "Score",
  number: "Number",
  integer: "Integer",
  decimal: "Decimal",
  percentage: "Percentage",
  range: "Range",
  rating: "Rating",
  counter: "Counter",
  date: "Date",
  time: "Time",
  datetime: "Date and time",
  note: "Note",
  acknowledge: "Acknowledgement",
  hidden: "Hidden value",
  calculate: "Calculation",
};
// Older drafts can still be opened and converted without deleting their questions.
const retired = {
  bearing: "Bearing",
  barcode: "Barcode / QR",
  geopoint: "GPS point",
  geotrace: "GPS route",
  geoshape: "GPS area",
  image: "Photo",
  audio: "Audio",
  video: "Video",
  file: "File",
  signature: "Signature",
  drawing: "Drawing",
};
export const fieldNames = { ...types, ...retired };
export type Kind = keyof typeof fieldNames;
export const comparisons = {
  equals: "is",
  differs: "is not",
  contains: "contains",
  notContains: "does not contain",
  starts: "starts with",
  ends: "ends with",
  above: "greater than",
  below: "less than",
  gte: "at least",
  lte: "at most",
  between: "between",
  before: "before",
  after: "after",
  onBefore: "on or before",
  onAfter: "on or after",
  anyOf: "includes any",
  noneOf: "includes none",
  allOf: "includes all",
  first: "ranked first",
  minLength: "minimum length",
  maxLength: "maximum length",
  minCount: "at least this many",
  maxCount: "at most this many",
  empty: "is empty",
  answered: "has an answer",
};
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const label = z.string().trim().min(1).max(80);
const match = z.enum(["all", "any"]);
const rule = z.object({
  source: id,
  op: z.enum(Object.keys(comparisons) as (keyof typeof comparisons)[]),
  value: z.string().trim().max(400).default(""),
  upper: z.string().trim().max(400).optional(),
  values: z.array(label).max(10).optional(),
  reference: id.optional(),
});
const rules = z.array(rule).max(8);
const group = z.object({ match, rules: rules.min(1) });
const route = z.object({
  to: z.union([id, z.literal("@end")]),
  match,
  rules,
  groups: z.array(group).max(4).optional(),
});
export const calculations = {
  sum: "Sum",
  difference: "Subtract",
  product: "Multiply",
  ratio: "Divide",
  avg: "Average",
  min: "Minimum",
  max: "Maximum",
  count: "Count answers",
};
export const field = z.object({
  id,
  text: z.string().trim().min(1).max(400),
  kind: z.enum(Object.keys(fieldNames) as Kind[]),
  options: z.array(label).max(10).default([]),
  spokenOptions: z.array(label).max(2).optional(),
  participation: z.literal(true).optional(),
  required: z.boolean().default(false),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  step: z.number().positive().optional(),
  match: match.default("all"),
  rules: rules.default([]),
  groups: z.array(group).max(4).optional(),
  routes: z.array(route).max(10).optional(),
  checks: rules.optional(),
  checkMatch: match.optional(),
  requiredIf: group.optional(),
  sectionIf: group.optional(),
  hint: z.string().trim().max(200).optional(),
  guidance: z.string().trim().max(200).optional(),
  invalidMessage: z.string().trim().max(200).optional(),
  requiredMessage: z.string().trim().max(200).optional(),
  defaultValue: z.string().trim().max(400).optional(),
  section: z.string().trim().max(80).optional(),
  rows: z.array(label).max(10).optional(),
  other: z.boolean().optional(),
  calculation: z
    .object({
      fn: z.enum(Object.keys(calculations) as (keyof typeof calculations)[]),
      sources: z.array(id).min(1).max(9),
    })
    .optional(),
});
export type Field = z.infer<typeof field>;
export type Rule = z.infer<typeof rule>;
export type Group = z.infer<typeof group>;
export type Route = z.infer<typeof route>;
export type Form = z.infer<typeof formSchema>;
export type Answer = string | string[];
export const multipleOptions = (kind: Kind) =>
  ["single", "multiple", "dropdown", "rank", "matrix"].includes(kind);
export const numeric = (kind: Kind) =>
  [
    "number",
    "integer",
    "decimal",
    "range",
    "rating",
    "percentage",
    "calculate",
    "counter",
    "bearing",
  ].includes(kind);
export const temporal = (kind: Kind) => ["date", "time", "datetime"].includes(kind);
export const automatic = (kind: Kind) => kind === "hidden" || kind === "calculate";
export const grid = (kind: Kind) => kind === "score" || kind === "matrix";
export const arrayAnswer = (kind: Kind) => grid(kind) || kind === "rank" || kind === "multiple";
export const device = (kind: Kind) => Object.hasOwn(retired, kind);
export const privateField = (f: Field) =>
  device(f.kind) || automatic(f.kind) || ["email", "phone", "barcode", "note"].includes(f.kind);
export const phoneCompatible = (fields?: Field[] | null) => !fields?.some((f) => device(f.kind));
export function canAskParticipation(f?: Field) {
  return (
    f?.kind === "yesno" &&
    !f.defaultValue &&
    !f.checks?.length &&
    !f.rules.length &&
    !f.groups?.length &&
    !f.sectionIf &&
    !f.requiredIf
  );
}
export const timeInput = (kind: Kind) => (kind === "datetime" ? "datetime-local" : kind);
export const hasValue = (op: Rule["op"]) => op !== "answered" && op !== "empty";
export const multiValue = (op: Rule["op"]) => ["allOf", "anyOf", "noneOf"].includes(op);
export const countOp = (op: Rule["op"]) =>
  ["minCount", "maxCount", "minLength", "maxLength"].includes(op);
export function choices(f: Field) {
  if (f.kind === "yesno") return ["Yes", "No"];
  if (f.kind === "acknowledge") return ["Acknowledged"];
  if (f.kind === "rating" || f.kind === "score")
    return Array.from({ length: f.max === 10 ? 10 : 5 }, (_, i) => String(i + 1));
  return f.options;
}
export function operators(f: Field): Rule["op"][] {
  if (device(f.kind) || f.kind === "note") return ["answered", "empty"];
  const ops: Rule["op"][] = ["equals", "differs"];
  if (numeric(f.kind)) ops.push("above", "below", "gte", "lte", "between");
  if (temporal(f.kind)) ops.push("before", "after", "onBefore", "onAfter", "between");
  if (["text", "long", "url", "phone", "email", "barcode", "hidden"].includes(f.kind))
    ops.push("contains", "notContains", "starts", "ends", "minLength", "maxLength");
  if (choices(f).length) ops.push("anyOf", "noneOf");
  if (arrayAnswer(f.kind)) ops.push("allOf", "minCount", "maxCount");
  if (f.kind === "rank") ops.push("first");
  return [...ops, "empty", "answered"];
}
export function makeRule(f: Field): Rule {
  return { source: f.id, op: operators(f)[0] ?? "answered", value: choices(f)[0] ?? "" };
}
type Condition = { match: Field["match"]; rules: Rule[]; groups?: Group[]; sectionIf?: Group };
const flatten = (c: Condition) => [...c.rules, ...(c.groups ?? []).flatMap((g) => g.rules)];
export function inbound(f: Field) {
  return [...flatten(f), ...(f.requiredIf?.rules ?? []), ...(f.sectionIf?.rules ?? [])];
}
export function references(f: Field) {
  const prev = new Set(inbound(f).map((r) => r.source));
  for (const r of [...inbound(f), ...(f.checks ?? []), ...(f.routes ?? []).flatMap(flatten)])
    if (r.reference) prev.add(r.reference);
  for (const source of f.calculation?.sources ?? []) prev.add(source);
  for (const r of (f.routes ?? []).flatMap(flatten)) if (r.source !== f.id) prev.add(r.source);
  return prev;
}
export function dependsOn(f: Field, source: string) {
  return references(f).has(source) || !!f.routes?.some((r) => r.to === source);
}
export function mapRules(f: Field, update: (r: Rule) => Rule): Field {
  const rewrite = (g: Group) => ({ ...g, rules: g.rules.map(update) });
  return {
    ...f,
    rules: f.rules.map(update),
    groups: f.groups?.map(rewrite),
    checks: f.checks?.map(update),
    requiredIf: f.requiredIf && rewrite(f.requiredIf),
    sectionIf: f.sectionIf && rewrite(f.sectionIf),
    routes: f.routes?.map((r) => ({
      ...r,
      rules: r.rules.map(update),
      groups: r.groups?.map(rewrite),
    })),
  };
}
export function cloneBlock(fields: Field[], suffix: string) {
  const ids = new Map(fields.map((f) => [f.id, crypto.randomUUID()]));
  const replace = (key: string) => ids.get(key) ?? key;
  return fields.map((f) => {
    const next = mapRules(f, (r) => ({
      ...r,
      source: replace(r.source),
      reference: r.reference && replace(r.reference),
    }));
    return {
      ...next,
      participation: undefined,
      id: replace(f.id),
      section: suffix || f.section,
      calculation: next.calculation && {
        ...next.calculation,
        sources: next.calculation.sources.map(replace),
      },
      routes: next.routes?.map((r) => ({ ...r, to: replace(r.to) })),
    };
  });
}
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const isNumber = (v: string) => decimal.test(v) && Number.isFinite(Number(v));
function validDate(kind: Kind, v: string): boolean {
  if (kind === "date") return z.iso.date().safeParse(v).success;
  if (kind === "time") return /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  return (
    v.length === 16 &&
    v[10] === "T" &&
    validDate("date", v.slice(0, 10)) &&
    validDate("time", v.slice(11))
  );
}
const normalize = (v: string) => v.trim().toLowerCase();
const distinct = (labels: string[]) => new Set(labels.map(normalize)).size === labels.length;
export function ruleError(r: Rule, source: Field, previous: Field[]) {
  if (!operators(source).includes(r.op)) return "Update the comparison for the answer type.";
  if (!hasValue(r.op)) return "";
  if (r.reference) {
    const ref = previous.find((f) => f.id === r.reference);
    return ref &&
      canCompare(source, ref) &&
      !multiValue(r.op) &&
      !countOp(r.op) &&
      r.op !== "between"
      ? ""
      : "Choose a compatible earlier answer.";
  }
  const values = choices(source);
  if (multiValue(r.op))
    return r.values?.length && r.values.every((v) => values.includes(v))
      ? ""
      : "Select valid options.";
  if (!r.value) return "Enter a comparison value.";
  if (countOp(r.op)) return /^\d{1,4}$/.test(r.value) ? "" : "Enter a whole count.";
  if (values.length && !values.includes(r.value)) return "Choose a valid comparison option.";
  const terms = r.op === "between" ? [r.value, r.upper ?? ""] : [r.value];
  if (numeric(source.kind) && terms.some((t) => !isNumber(t))) return "Compare with a number.";
  if (temporal(source.kind) && terms.some((t) => !validDate(source.kind, t)))
    return "Enter a valid date or time.";
  if (
    r.op === "between" &&
    (numeric(source.kind) ? Number(r.value) > Number(r.upper) : r.value > (r.upper ?? ""))
  )
    return "The lower limit must come first.";
  return "";
}
export const canCompare = (a: Field, b: Field) =>
  (numeric(a.kind) && numeric(b.kind)) ||
  (a.kind === b.kind && !arrayAnswer(a.kind) && !device(a.kind));
export const formSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    language: z.enum(languages),
    fields: z.array(field).min(1).max(10),
  })
  .superRefine(({ fields }, ctx) => {
    const seen = new Map<string, Field>();
    fields.forEach((f, i) => {
      function issue(message: string) {
        ctx.addIssue({
          code: "custom",
          path: ["fields", i],
          message: `Question ${i + 1}: ${message}`,
        });
      }
      if (device(f.kind)) issue("Choose a field that can be answered by phone.");
      if (f.participation && (i !== 0 || !canAskParticipation(f)))
        issue(
          "Use an unconditional Yes / No question at Q1 for permission, or change Participation in Tools.",
        );
      if (
        f.spokenOptions &&
        (!["yesno", "acknowledge"].includes(f.kind) ||
          f.spokenOptions.length !== choices(f).length ||
          !distinct(f.spokenOptions))
      )
        issue("Check the translated choices.");
      if (seen.has(f.id)) issue("Duplicate question identifier.");
      if (multipleOptions(f.kind)) {
        if (f.options.length < 2 || !distinct(f.options))
          issue("Enter at least two distinct choices.");
      } else if (f.options.length) issue("Unexpected choices.");
      if (grid(f.kind) ? !f.rows?.length || !distinct(f.rows) : !!f.rows?.length)
        issue("Check the matrix rows.");
      if ((f.kind === "rating" || f.kind === "score") && f.max !== 5 && f.max !== 10)
        issue("Choose a 5 or 10 point scale.");
      if (!numeric(f.kind) && f.kind !== "score" && (f.min !== undefined || f.max !== undefined))
        issue("Unexpected numeric limits.");
      if (f.min !== undefined && f.max !== undefined && f.min > f.max)
        issue("Minimum exceeds maximum.");
      if (
        f.kind === "range" &&
        (f.min === undefined || f.max === undefined || f.min === f.max || !f.step)
      )
        issue("Set both range limits and a positive step.");
      if (f.step !== undefined && f.kind !== "range") issue("Unexpected step.");
      if (f.other && !["single", "multiple", "dropdown"].includes(f.kind))
        issue("Other needs a choice question.");
      if (
        (automatic(f.kind) || f.kind === "note") &&
        (f.required || f.requiredIf || f.checks?.length)
      )
        issue("This field collects no answer.");
      if (f.kind === "acknowledge" && f.defaultValue) issue("Acknowledgements must be explicit.");
      if (f.kind === "hidden" && !f.defaultValue) issue("Enter a hidden value.");
      if (f.kind === "calculate") {
        const calc = f.calculation;
        if (
          !calc ||
          !distinct(calc.sources) ||
          calc.sources.some((id) => {
            const s = seen.get(id);
            return !s || (calc.fn !== "count" && !numeric(s.kind));
          })
        )
          issue("Select earlier inputs for the calculation.");
        if (calc && ["ratio", "difference"].includes(calc.fn) && calc.sources.length !== 2)
          issue("Select exactly two inputs.");
      } else if (f.calculation) issue("Unexpected calculation.");
      if (
        f.defaultValue &&
        f.kind !== "hidden" &&
        (automatic(f.kind) ||
          arrayAnswer(f.kind) ||
          device(f.kind) ||
          f.kind === "note" ||
          answerError({ ...f, checks: [] }, f.defaultValue))
      )
        issue("Check the default answer.");
      const validate = (r: Rule, source?: Field) => {
        if (!source) return issue("The condition must refer to an earlier question.");
        const message = ruleError(r, source, fields.slice(0, i));
        if (message) issue(message);
      };
      for (const r of inbound(f)) validate(r, seen.get(r.source));
      for (const r of f.checks ?? []) validate(r, r.source === f.id ? f : undefined);
      for (const [j, route] of (f.routes ?? []).entries()) {
        if (route.to !== "@end" && !fields.slice(i + 1).some((t) => t.id === route.to))
          issue("Links must lead forward.");
        if (!flatten(route).length && j !== (f.routes?.length ?? 0) - 1)
          issue("Otherwise must be the last route.");
        for (const r of flatten(route)) validate(r, r.source === f.id ? f : seen.get(r.source));
      }
      seen.set(f.id, f);
    });
  });
export function blank(text = "", key: string = crypto.randomUUID()): Field {
  return { id: key, text, kind: "text", required: false, options: [], match: "all", rules: [] };
}
export function toForm(draft: Draft): Form {
  return {
    title: draft.title,
    language: draft.language,
    fields: draft.fields ?? draft.questions.map((q, i) => blank(q, `q${i + 1}`)),
  };
}
export function toDraft(form: Form): Draft {
  return { ...form, questions: form.fields.map((f) => f.text) };
}
export function move(fields: Field[], from: number, to: number) {
  if (from === to || !fields[from] || !fields[to]) return fields;
  const result = fields.slice();
  result.splice(to, 0, ...result.splice(from, 1));
  const seen = new Set<string>();
  for (const f of result) {
    if ([...references(f)].some((key) => !seen.has(key)) || f.routes?.some((r) => seen.has(r.to)))
      return fields;
    seen.add(f.id);
  }
  return result;
}

function matches(r: Rule, answers: Map<string, Answer>, fields: Field[]) {
  const raw = answers.get(r.source) ?? "";
  const values = (Array.isArray(raw) ? raw : [raw]).map(normalize).filter(Boolean);
  if (r.op === "empty") return !values.length;
  if (!values.length) return false;
  if (r.op === "answered") return true;
  const source = fields.find((f) => f.id === r.source);
  if (!source) return false;
  const ref = r.reference ? answers.get(r.reference) : r.value;
  if (typeof ref !== "string" || (!ref && r.reference)) return false;
  const v = normalize(ref),
    first = values[0] ?? "";
  const numericSource = numeric(source.kind);
  const equal = numericSource ? Number(first) === Number(v) : values.includes(v);
  const selected = (r.values ?? []).map(normalize);
  const n = Number(first),
    target = Number(v);
  switch (r.op) {
    case "equals":
      return equal;
    case "differs":
      return !equal;
    case "contains":
      return first.includes(v);
    case "notContains":
      return !first.includes(v);
    case "starts":
      return first.startsWith(v);
    case "ends":
      return first.endsWith(v);
    case "above":
      return n > target;
    case "below":
      return n < target;
    case "gte":
      return n >= target;
    case "lte":
      return n <= target;
    case "before":
      return first < v;
    case "after":
      return first > v;
    case "onBefore":
      return first <= v;
    case "onAfter":
      return first >= v;
    case "between":
      return numericSource
        ? n >= target && n <= Number(r.upper)
        : first >= v && first <= normalize(r.upper ?? "");
    case "anyOf":
      return selected.some((s) => values.includes(s));
    case "noneOf":
      return selected.every((s) => !values.includes(s));
    case "allOf":
      return selected.every((s) => values.includes(s));
    case "first":
      return first === v;
    case "minLength":
      return [...first].length >= target;
    case "maxLength":
      return [...first].length <= target;
    case "minCount":
      return values.length >= target;
    case "maxCount":
      return values.length <= target;
  }
}
export function visible(c: Condition, answers: Map<string, Answer>, fields: Field[]): boolean {
  if (c.sectionIf && !visible(c.sectionIf, answers, fields)) return false;
  const results = [
    ...c.rules.map((r) => matches(r, answers, fields)),
    ...(c.groups ?? []).map((g) => visible(g, answers, fields)),
  ];
  return !results.length || (c.match === "any" ? results.some(Boolean) : results.every(Boolean));
}
export function requiredNow(f: Field, answers: Map<string, Answer>, fields: Field[]) {
  return (
    !!f.participation || f.required || !!(f.requiredIf && visible(f.requiredIf, answers, fields))
  );
}
export function answerError(
  f: Field,
  answer: Answer,
  answers = new Map<string, Answer>(),
  fields: Field[] = [f],
) {
  const list = Array.isArray(answer) ? answer : [answer.trim()];
  const text = list.join(", ").trim();
  if (!text)
    return requiredNow(f, answers, fields)
      ? f.requiredMessage || "Please answer this question."
      : "";
  if (list.some((v) => !v.trim())) return "Complete every answer.";
  if (text.length > 2000) return "Shorten your answer.";
  if (arrayAnswer(f.kind) !== Array.isArray(answer)) return "Check the answer type.";
  if (grid(f.kind) && list.length !== f.rows?.length) return "Answer each row.";
  if (!grid(f.kind) && !distinct(list)) return "Choose each answer once.";
  if (f.kind === "rank" && list.length !== f.options.length) return "Rank every choice.";
  const values = choices(f);
  if (
    values.length &&
    !list.every((a) => values.includes(a) || (f.other && /^Other: .{1,70}$/.test(a)))
  )
    return "Choose a listed answer.";
  if (numeric(f.kind)) {
    const n = Number(text);
    if (!isNumber(text)) return "Enter a number.";
    if ((f.kind === "integer" || f.kind === "counter") && !Number.isSafeInteger(n))
      return "Enter a whole number.";
    if (f.kind === "counter" && n < 0) return "Enter a nonnegative count.";
    if (f.kind === "percentage" && (n < 0 || n > 100)) return "Use 0 to 100 percent.";
    if (f.kind === "bearing" && (n < 0 || n >= 360))
      return "Use a bearing from 0 up to 360 degrees.";
    if (f.min !== undefined && n < f.min) return f.invalidMessage || `Enter at least ${f.min}.`;
    if (f.max !== undefined && n > f.max) return f.invalidMessage || `Enter at most ${f.max}.`;
    if (f.step) {
      const ticks = (n - (f.min ?? 0)) / f.step;
      if (Math.abs(ticks - Math.round(ticks)) > 1e-7) return `Use steps of ${f.step}.`;
    }
  }
  if (temporal(f.kind) && !validDate(f.kind, text)) return "Enter a valid date or time.";
  if (f.kind === "url" && !z.url({ protocol: /^https?$/ }).safeParse(text).success)
    return "Enter a web address with http or https.";
  if (f.kind === "email" && !z.email().safeParse(text).success) return "Enter an email address.";
  if (f.kind === "phone" && !/^\+?\d{7,15}$/.test(text.replace(/[ ()-]/g, "")))
    return "Enter a phone number.";
  if (
    f.checks?.length &&
    !visible(
      { rules: f.checks, match: f.checkMatch ?? "all" },
      new Map(answers).set(f.id, answer),
      fields,
    )
  )
    return f.invalidMessage || "This answer does not meet the validation rules.";
  return "";
}
function compute(f: Field, answers: Map<string, Answer>) {
  if (f.kind === "hidden") return f.defaultValue ?? "";
  const calc = f.calculation;
  if (!calc) return "";
  const raw = calc.sources.map((id) => answers.get(id));
  if (calc.fn === "count") return String(raw.filter((x) => x?.length).length);
  if (raw.some((x) => !x || Array.isArray(x) || !isNumber(x))) return "";
  const nums = raw.map(Number);
  const sum = nums.reduce((a, b) => a + b, 0);
  const [a = 0, b = 0] = nums;
  const n = {
    sum,
    difference: a - b,
    ratio: a / b,
    avg: sum / nums.length,
    min: Math.min(...nums),
    max: Math.max(...nums),
    product: nums.reduce((x, y) => x * y, 1),
  }[calc.fn];
  return Number.isFinite(n) ? String(Number(n.toPrecision(12))) : "";
}
// Resolve forward-only routes in survey order, re-evaluating hidden values after every edit.
export function walk(fields: Field[], provided: Map<string, Answer>) {
  const answers = new Map<string, Answer>();
  let target: string | undefined;
  for (const f of fields) {
    if (target && target !== f.id) continue;
    target = undefined;
    if (!visible(f, answers, fields)) continue;
    const answer = automatic(f.kind) ? compute(f, answers) : provided.get(f.id);
    if (answer === undefined) return { answers, current: f };
    answers.set(f.id, answer);
    if (f.participation && answer !== "Yes") break;
    target = f.routes?.find((route) => visible(route, answers, fields))?.to;
  }
  return { answers, current: undefined };
}
export function displayAnswer(f: Field, a: Answer) {
  if (!Array.isArray(a)) return a;
  if (grid(f.kind)) return a.map((v, i) => `${f.rows?.[i]} · ${v}`).join("; ");
  return a.join(f.kind === "rank" ? " → " : ", ");
}

export function makeSection(
  rows: Field[],
  name: string,
  count: number,
  gate?: Group,
  countId?: string,
) {
  return Array.from({ length: count }, (_, i) => {
    const section = i === 0 ? name || undefined : `${name} · ${i + 1}`;
    const block = i === 0 ? rows : cloneBlock(rows, section ?? "");
    const sectionIf: Group | undefined = countId
      ? { match: "all", rules: [{ source: countId, op: "gte", value: String(i + 1) }] }
      : gate;
    return block.map((f) => ({ ...f, section, sectionIf }));
  }).flat();
}
