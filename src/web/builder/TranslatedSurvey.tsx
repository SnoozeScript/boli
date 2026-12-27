import { type Form, formSchema } from "../../builder";
import type { Language } from "../../shared";
import { useTranslation } from "../Language";
import { spokenLabels } from "./labels";
import { demo } from "./voice";

export async function translateSurvey(form: Form, target: Language, signal: AbortSignal) {
  const response = await demo("translate", JSON.stringify({ form, target }), signal);
  const result = formSchema.safeParse(await response.json());
  if (
    !result.success ||
    result.data.language !== target ||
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
