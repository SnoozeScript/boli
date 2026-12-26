import { type Answer, arrayAnswer, choices, type Field, numeric, temporal } from "../builder";
import { type Language, speechLocales, templateLanguages } from "../shared";

type CallingLanguage = (typeof templateLanguages)[number];
type Labels = [name: string, yes: string, no: string];
const labels: Record<CallingLanguage, Labels> = {
  English: ["English", "Yes", "No"],
  Hindi: ["हिन्दी", "हाँ", "नहीं"],
  Tamil: ["தமிழ்", "ஆம்", "இல்லை"],
  Telugu: ["తెలుగు", "అవును", "కాదు"],
  Bengali: ["বাংলা", "হ্যাঁ", "না"],
  Marathi: ["मराठी", "हो", "नाही"],
  Gujarati: ["ગુજરાતી", "હા", "ના"],
  Kannada: ["ಕನ್ನಡ", "ಹೌದು", "ಇಲ್ಲ"],
  Malayalam: ["മലയാളം", "അതെ", "ഇല്ല"],
  Punjabi: ["ਪੰਜਾਬੀ", "ਹਾਂ", "ਨਹੀਂ"],
  Odia: ["ଓଡ଼ିଆ", "ହଁ", "ନା"],
  Assamese: ["অসমীয়া", "হয়", "নহয়"],
};

function clean(text: string) {
  return text
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[.!।]+$/u, "")
    .trim();
}

export function callingLanguage(text: string): Language | undefined {
  const name = clean(text);
  return templateLanguages.find((l) =>
    [l, speechLocales[l], speechLocales[l].split("-")[0] ?? "", labels[l][0]].some(
      (alias) => clean(alias) === name,
    ),
  );
}

// Only accept unambiguous replies. A greeting, language name or silence never agrees.
export function binary(value: string, field?: Field) {
  const v = clean(value)
    .replace(/[’‘]/gu, "'")
    .replace(/[,،\s]+/gu, " ");
  if (!v) return;
  if (
    /^(?:no|no thanks|no thank you|nahi|नही|नहीं|(?:no )?i (?:do not|don't) (?:consent|agree|want to participate)|i decline)$/u.test(
      v,
    )
  )
    return "No";
  if (/^(?:yes|yes please|yes i do|(?:yes )?i (?:consent|agree)|haan|हां)$/u.test(v)) return "Yes";
  for (const [, yes, no] of Object.values(labels)) {
    if (clean(yes) === v) return "Yes";
    if (clean(no) === v) return "No";
  }
  if (field?.spokenOptions) {
    const i = field.spokenOptions.findIndex((s) => clean(s) === v);
    if (i >= 0) return i === 0 ? "Yes" : "No";
  }
}

const digits = (s: string) =>
  s.replace(
    /[\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\u0b66-\u0b6f\u0be6-\u0bef\u0c66-\u0c6f\u0ce6-\u0cef\u0d66-\u0d6f]/gu,
    (d) => String((d.charCodeAt(0) & 15) - 6),
  );

export function canonicalAnswer(f: Field, raw: Answer): Answer {
  const options = choices(f);
  function scalar(s: string) {
    const text = s.trim();
    if (!text) return "";
    if (f.kind === "yesno") return binary(text, f) ?? text;
    if (f.kind === "acknowledge" && binary(text) === "Yes") return "Acknowledged";
    if (numeric(f.kind) || f.kind === "score" || temporal(f.kind) || f.kind === "phone")
      return digits(f.kind === "percentage" ? text.replace(/\s*%$/, "") : text);
    if (options.length) {
      const label = text.normalize("NFC").toLowerCase();
      const i = (f.spokenOptions ?? options).findIndex(
        (s) => s.normalize("NFC").toLowerCase() === label,
      );
      if (i >= 0) return options[i] ?? text;
    }
    return text;
  }
  if (Array.isArray(raw)) return raw.map(scalar);
  if (!arrayAnswer(f.kind) || !raw.trim()) return scalar(raw);
  try {
    const values: unknown = JSON.parse(raw);
    if (Array.isArray(values) && values.every((s) => typeof s === "string"))
      return values.map(scalar);
  } catch {
    // A single exact choice can be submitted without a JSON array.
  }
  return [scalar(raw)];
}
