import { z } from "zod";
import { countOp, type Form, formSchema, hasValue, mapRules, multiValue } from "../builder";
import { hasVoice, type Language } from "../shared";
import { languageCode } from "../voice-survey";

const translated = z.object({ translated_text: z.string().trim().min(1) });
export async function translateForm(
  form: Form,
  target: Language,
  translate: (body: object) => Promise<unknown>,
) {
  const colloquial = hasVoice(form.language) && hasVoice(target);
  const sources = new Map(form.fields.map((f) => [f.id, f]));
  const terms = new Set<string>([form.title]);
  function translatedRule(id: string) {
    const kind = sources.get(id)?.kind;
    return (
      kind && ["text", "long", "single", "multiple", "dropdown", "rank", "matrix"].includes(kind)
    );
  }
  function rewrite(f: Form["fields"][number], lookup: (text: string) => string) {
    return mapRules(
      {
        ...f,
        text: lookup(f.text),
        options: f.options.map(lookup),
        rows: f.rows?.map(lookup),
        section: f.section && lookup(f.section),
        hint: f.hint && lookup(f.hint),
        guidance: f.guidance && lookup(f.guidance),
        invalidMessage: f.invalidMessage && lookup(f.invalidMessage),
        requiredMessage: f.requiredMessage && lookup(f.requiredMessage),
        defaultValue:
          f.defaultValue && translatedRule(f.id) ? lookup(f.defaultValue) : f.defaultValue,
      },
      (r) =>
        hasValue(r.op) && translatedRule(r.source) && !r.reference && !countOp(r.op)
          ? { ...r, value: multiValue(r.op) ? "" : lookup(r.value), values: r.values?.map(lookup) }
          : r,
    );
  }
  for (const f of form.fields)
    rewrite(f, (text) => {
      terms.add(text);
      return text;
    });
  const translatedTerms = new Map<string, string>();
  const queue = [...terms];
  // Bound parallelism and preserve option identity even when translations vary by context.
  while (queue.length) {
    await Promise.all(
      queue.splice(0, 4).map(async (input) => {
        const response = await translate({
          input,
          source_language_code: languageCode(form.language),
          target_language_code: languageCode(target),
          model: colloquial ? "mayura:v1" : "sarvam-translate:v1",
          mode: colloquial ? "modern-colloquial" : "formal",
        });
        translatedTerms.set(input, translated.parse(response).translated_text);
      }),
    );
  }
  const lookup = (text: string) => translatedTerms.get(text) ?? text;
  return formSchema.parse({
    title: lookup(form.title),
    language: target,
    fields: form.fields.map((f) => rewrite(f, lookup)),
  });
}
