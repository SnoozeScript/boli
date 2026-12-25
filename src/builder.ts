import { z } from "zod";
import { type Draft, languages } from "./shared";

export const types = {
  text: "Short answer",
  long: "Long answer",
  number: "Number",
  rating: "Rating",
  yesno: "Yes / No",
  single: "Single choice",
  multiple: "Multiple choice",
  dropdown: "Dropdown",
  date: "Date",
  email: "Email",
  phone: "Phone",
};
export const comparisons = {
  equals: "is",
  differs: "is not",
  contains: "contains",
  above: "is greater than",
  below: "is less than",
  empty: "is empty",
  answered: "has an answer",
};
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const rule = z.object({
  source: id,
  op: z.enum(Object.keys(comparisons) as (keyof typeof comparisons)[]),
  value: z.string().trim().max(400).default(""),
});
const field = z.object({
  id,
  text: z.string().trim().min(1).max(400),
  kind: z.enum(Object.keys(types) as (keyof typeof types)[]),
  options: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
  required: z.boolean().default(false),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  match: z.enum(["all", "any"]).default("all"),
  rules: z.array(rule).max(5).default([]),
});
export type Field = z.infer<typeof field>;
export type Rule = z.infer<typeof rule>;
export type Form = z.infer<typeof formSchema>;
export const multipleOptions = (kind: Field["kind"]) =>
  ["single", "multiple", "dropdown"].includes(kind);
export function choices(f: Field) {
  if (f.kind === "yesno") return ["Yes", "No"];
  if (f.kind === "rating")
    return Array.from({ length: f.max === 10 ? 10 : 5 }, (_, i) => String(i + 1));
  return f.options;
}
export const hasValue = (op: Rule["op"]) => op !== "answered" && op !== "empty";
export function operators(f: Field): Rule["op"][] {
  const ops: Rule["op"][] = ["equals", "differs"];
  if (f.kind === "number" || f.kind === "rating") ops.push("above", "below");
  if (f.kind === "text" || f.kind === "long") ops.push("contains");
  return [...ops, "empty", "answered"];
}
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
      if (seen.has(f.id)) issue("Duplicate question identifier.");
      if (multipleOptions(f.kind)) {
        if (
          f.options.length < 2 ||
          new Set(f.options.map((v) => v.toLowerCase())).size !== f.options.length
        )
          issue("Enter at least two distinct choices.");
      } else if (f.options.length) issue("Unexpected choices.");
      if (f.kind === "rating" && f.max !== 5 && f.max !== 10)
        issue("Choose a 5 or 10 point scale.");
      if (
        (f.min !== undefined && f.kind !== "number") ||
        (f.max !== undefined && !["number", "rating"].includes(f.kind))
      )
        issue("Limits only apply to numbers and ratings.");
      if (f.min !== undefined && f.max !== undefined && f.min > f.max)
        issue("Minimum exceeds maximum.");
      for (const r of f.rules) {
        const source = seen.get(r.source);
        if (!source) {
          issue("The condition must refer to an earlier question.");
          continue;
        }
        if (!operators(source).includes(r.op))
          issue("Update the condition for the new answer type.");
        if (!hasValue(r.op)) continue;
        if (!r.value) issue("Enter a comparison value.");
        const values = choices(source);
        if (values.length && !values.includes(r.value)) issue("Choose a valid comparison option.");
        if (source.kind === "number" && !Number.isFinite(Number(r.value)))
          issue("Compare with a number.");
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
    if (f.rules.some((r) => !seen.has(r.source))) return fields;
    seen.add(f.id);
  }
  return result;
}
export type Answer = string | string[];
const normalize = (v: string) => v.trim().toLowerCase();
export function visible(f: Field, answers: Map<string, Answer>, fields: Field[]) {
  function matches(r: Rule) {
    const raw = answers.get(r.source) ?? "";
    const values = (Array.isArray(raw) ? raw : [raw]).map(normalize).filter(Boolean);
    if (r.op === "empty") return values.length === 0;
    if (!values.length) return false;
    const v = normalize(r.value);
    const equal =
      fields.find((q) => q.id === r.source)?.kind === "number"
        ? Number(values[0]) === Number(v)
        : values.includes(v);
    switch (r.op) {
      case "answered":
        return true;
      case "equals":
        return equal;
      case "differs":
        return !equal;
      case "contains":
        return values.some((t) => t.includes(v));
      case "above":
        return Number(values[0]) > Number(v);
      case "below":
        return Number(values[0]) < Number(v);
    }
  }
  return !f.rules.length || (f.match === "any" ? f.rules.some(matches) : f.rules.every(matches));
}
export function answerError(f: Field, answer: Answer) {
  const text = Array.isArray(answer) ? answer.join(", ") : answer.trim();
  if (!text) return f.required ? "Please answer this question." : "";
  const values = choices(f);
  if (values.length && !(Array.isArray(answer) ? answer : [text]).every((a) => values.includes(a)))
    return "Choose a listed answer.";
  if (f.kind === "number") {
    if (!Number.isFinite(Number(text))) return "Enter a number.";
    if (f.min !== undefined && Number(text) < f.min) return `Enter at least ${f.min}.`;
    if (f.max !== undefined && Number(text) > f.max) return `Enter at most ${f.max}.`;
  }
  if (f.kind === "date" && !z.iso.date().safeParse(text).success) return "Enter a valid date.";
  if (f.kind === "email" && !z.email().safeParse(text).success) return "Enter an email address.";
  if (f.kind === "phone" && !/^\+?\d{7,15}$/.test(text.replace(/[ ()-]/g, "")))
    return "Enter a phone number.";
  return "";
}
