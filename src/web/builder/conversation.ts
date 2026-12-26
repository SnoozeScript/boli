import {
  type Answer,
  answerError,
  arrayAnswer,
  choices,
  type Field,
  type Form,
  grid,
  numeric,
  requiredNow,
  walk,
} from "../../builder";
import type { Language } from "../../shared";
import type { TurnResult } from "../../voice-survey";
import { spokenLabels } from "./labels";

export type Exchange = {
  key?: string;
  id: string;
  text: string;
  detected?: Language;
  fallback?: boolean;
  reply: string;
  // An omitted answer keeps the same question open. An empty string is a deliberate skip.
  answer?: Answer;
};

export function progress(fields: Field[], history: Exchange[]) {
  const provided = new Map<string, Answer>();
  for (const { id, answer } of history) if (answer !== undefined) provided.set(id, answer);
  const { current, answers } = walk(fields, provided);
  return {
    provided,
    answers,
    current: current && { ...current, required: requiredNow(current, answers, fields) },
  };
}

export function questionText(f: Field, language: Language) {
  const options = spokenLabels(f, language);
  const rows = (f.rows ?? []).join(", ");
  return [f.text, f.hint, rows, options.join(", ")].filter(Boolean).join(" · ");
}

const thanks: Record<Language, string> = {
  English: "Thank you.",
  Hindi: "धन्यवाद।",
  Tamil: "நன்றி.",
  Telugu: "ధన్యవాదాలు.",
  Bengali: "ধন্যবাদ।",
  Marathi: "धन्यवाद.",
  Gujarati: "આભાર.",
  Kannada: "ಧನ್ಯವಾದಗಳು.",
  Malayalam: "നന്ദി.",
  Punjabi: "ਧੰਨਵਾਦ।",
  Odia: "ଧନ୍ୟବାଦ।",
  Assamese: "ধন্যবাদ।",
  Bodo: "साबायखर।",
  Dogri: "धन्नवाद।",
  Konkani: "धन्यवाद।",
  Kashmiri: "مہربانی۔",
  Maithili: "धन्यवाद।",
  Manipuri: "ꯊꯥꯒꯠꯆꯔꯤ꯫",
  Nepali: "धन्यवाद।",
  Sanskrit: "धन्यवादाः।",
  Santali: "ᱥᱟᱹᱨᱦᱟᱣ᱾",
  Sindhi: "مهرباني۔",
  Urdu: "شکریہ۔",
};

// The transcript and playback share the same wording, including when a route ends early.
export function agentPrompt(language: Language, current?: Field, previous?: Exchange) {
  if (previous && previous.answer === undefined) return previous.reply;
  if (current) return questionText(current, language);
  return previous ? thanks[language] : "";
}

export function replyHint(f: Field) {
  if (grid(f.kind)) return "Give one answer per row, in order, separated by commas.";
  if (f.kind === "rank") return "List all choices in order of preference, separated by commas.";
  if (f.kind === "multiple") return "Separate multiple choices with commas.";
  if (f.kind === "date") return "Use YYYY-MM-DD.";
  if (f.kind === "datetime") return "Use YYYY-MM-DDTHH:mm.";
  if (f.kind === "time") return "Use HH:mm.";
  if (f.other) return "For another choice, start with “Other:”.";
}

const clean = (s: string) =>
  s
    .trim()
    .replace(/[.।!?]+$/u, "")
    .trim()
    .toLowerCase();
const numbers = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];
function numeral(text: string) {
  const value = text.replace(
    /[\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\u0b66-\u0b6f\u0be6-\u0bef\u0c66-\u0c6f\u0ce6-\u0cef\u0d66-\u0d6f]/gu,
    (d) => String((d.charCodeAt(0) & 15) - 6),
  );
  const normalized = clean(value).replace(/^(?:about|around|i'd say|i think)\s+/, "");
  const index = numbers.indexOf(normalized);
  return index >= 0 ? String(index) : normalized;
}

// A refusal of consent is a No answer, even when the model mistakes it for
// a request to skip. Match complete replies so "Yes or no?" stays ambiguous.
function binaryAnswer(f: Field, language: Language, text: string, detected?: Language) {
  const normalize = (s: string) =>
    clean(s.normalize("NFC"))
      .replace(/[’‘]/gu, "'")
      .replace(/[.,!،؟۔।\s]+/gu, " ")
      .trim();
  const value = normalize(text);
  if (!value) return;
  if (
    /^(no|no thanks|no thank you|no i didn't|no i don't|no i do not|nope|nah|nahi|नहीं)$/u.test(
      value,
    )
  )
    return "No";
  if (
    /^(?:no )?i (?:(?:do not|don't|will not|won't) (?:consent|agree|give (?:my )?(?:consent|permission)|want to (?:participate|continue|take part))|decline|refuse)(?: to (?:participate|continue|take part|be recorded))?$/.test(
      value,
    )
  )
    return "No";
  if (
    /^(yes|yes please|yes i do|yes i did|yes absolutely|yeah|yep|sure|haan|हाँ|हां|(?:yes )?i (?:consent|agree))$/u.test(
      value,
    )
  )
    return "Yes";
  const locales = detected && detected !== language ? [language, detected] : [language];
  for (const locale of locales) {
    const labels = spokenLabels(f, locale);
    const index = labels.findIndex((label) => normalize(label) === value);
    if (index !== -1) return index === 0 ? "Yes" : "No";
  }
}

// Literal interpretation for browser speech, keyboard-only tests and Sarvam outages.
// Ambiguous replies must pass the same field and cross-question checks as a saved run.
function localAnswer(f: Field, language: Language, text: string): Answer {
  if (f.kind === "text" || f.kind === "long") return text;
  const said = text.replace(/[.।!?]+$/u, "").trim();
  if (numeric(f.kind)) return numeral(f.kind === "percentage" ? said.replace(/\s*%$/, "") : said);
  const values = choices(f);
  const labels = spokenLabels(f, language);
  function match(raw: string) {
    const value = clean(raw);
    const index = values.findIndex((v, i) => clean(v) === value || clean(labels[i] ?? v) === value);
    if (index >= 0) return values[index] ?? raw;
    if (f.kind === "acknowledge" && /^(ok|okay|i agree|yes|i understand)$/.test(value))
      return "Acknowledged";
    if (f.other && /^other:\s*\S/i.test(raw)) return raw.replace(/^other:\s*/i, "Other: ");
    return f.kind === "score" ? numeral(raw) : raw;
  }
  if (!arrayAnswer(f.kind)) return match(said);
  if (values.some((v) => clean(v) === clean(said))) return [match(said)];
  return said.split(/\s*[,;\n]\s*|\s+and\s+/i).map(match);
}

export function interpret(
  form: Form,
  question: Field,
  answers: Map<string, Answer>,
  text: string,
  turn?: TurnResult,
  detected?: Language,
): Exchange {
  const base = { id: question.id, text: text.trim(), detected };
  const instruction = clean(text);
  const binary =
    question.kind === "yesno" ? binaryAnswer(question, form.language, text, detected) : undefined;
  const action = binary
    ? "answer"
    : (turn?.action ??
      (/^(repeat|repeat that|say that again|please repeat)$/.test(instruction)
        ? "repeat"
        : /^(skip|skip this question)$/.test(instruction)
          ? "skip"
          : "answer"));
  if (action === "repeat") return { ...base, reply: questionText(question, form.language) };
  if (action === "clarify") return { ...base, reply: turn?.reply || "Could you say that again?" };
  const answer =
    binary ??
    (action === "skip" ? "" : turn ? turn.answer : localAnswer(question, form.language, base.text));
  const result = typeof answer === "string" ? answer.trim() : answer;
  if (result === null || (action === "answer" && !result.length))
    return { ...base, reply: "I missed that. Could you say it again?" };
  const error = answerError(question, result, answers, form.fields);
  if (error) return { ...base, reply: error };
  return { ...base, answer: result, reply: "" };
}
