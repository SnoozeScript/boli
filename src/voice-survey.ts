import { z } from "zod";
import { type Field, field, formSchema } from "./builder";
import { type Language, languages, speechLocales } from "./shared";

export const languageCode = (l: Language) => (l === "Odia" ? "od-IN" : speechLocales[l]);
export const languageFromCode = (code?: string | null) =>
  languages.find((l) => languageCode(l) === code || speechLocales[l] === code);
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
