import { choices, type Field } from "../../builder";
import { type Language, speechLocales } from "../../shared";

const yesNo: Record<string, string[]> = {
  "hi-IN": ["हाँ", "नहीं"],
  "ta-IN": ["ஆம்", "இல்லை"],
  "te-IN": ["అవును", "కాదు"],
  "bn-IN": ["হ্যাঁ", "না"],
  "mr-IN": ["हो", "नाही"],
  "gu-IN": ["હા", "ના"],
  "kn-IN": ["ಹೌದು", "ಇಲ್ಲ"],
  "ml-IN": ["അതെ", "ഇല്ല"],
  "pa-IN": ["ਹਾਂ", "ਨਹੀਂ"],
  "or-IN": ["ହଁ", "ନା"],
  "as-IN": ["হয়", "নহয়"],
};

export function spokenLabels(f: Field, language: Language) {
  if (f.spokenOptions) return f.spokenOptions;
  return f.kind === "yesno" ? (yesNo[speechLocales[language]] ?? choices(f)) : choices(f);
}
