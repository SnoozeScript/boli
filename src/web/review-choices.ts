// SPDX-License-Identifier: AGPL-3.0-or-later
import { arrayAnswer, automatic, blank, choices, type Field, type Form, toForm } from "../builder";
import { languageFromCode } from "../language";
import { languages, type Survey } from "../shared";
import { translateSurvey } from "./builder/TranslatedSurvey";

export function unmatchedChoice(field: Field, value: string | null | undefined) {
  return (
    !!value &&
    !field.participation &&
    !automatic(field.kind) &&
    field.kind !== "note" &&
    !field.other &&
    !arrayAnswer(field.kind) &&
    choices(field).length > 0 &&
    !choices(field).includes(value)
  );
}

export function reviewDraft(
  source: Survey,
  fields: Field[],
  answers: (string | null)[],
  spoken?: string | null,
) {
  const version = [toForm(source), ...(source.translations ?? [])].find(
    (v) => v.language === spoken,
  );
  return fields.map((field, i) => {
    const raw = answers[i] ?? null;
    if (!raw || !unmatchedChoice(field, raw)) return raw;

    const options = choices(field);
    const translated = version?.fields[i];
    const labels = [options, field.spokenOptions];
    if (translated && translated.kind === field.kind && translated.id === field.id)
      labels.push(translated.spokenOptions ?? choices(translated));
    return matchChoice(raw, options, labels);
  });
}

// Common survey scale labels can be matched even without a translation service.
// Keep each level distinct, including negative and intensified answers.
const scaleLabels = new Map([
  ["बहुत उपयोगी", "very useful"],
  ["कुछ उपयोगी", "somewhat useful"],
  ["बहुत उपयोगी नहीं है", "not very useful"],
  ["बिल्कुल उपयोगी नहीं है", "not at all useful"],
  ["बहुत सम्भावना है", "very likely"],
  ["संभावित", "likely"],
  ["असंभाव्य", "unlikely"],
  ["बहुत कम संभावना", "very unlikely"],
  ["बहुत संतुष्ट", "very satisfied"],
  ["संतुष्ट", "satisfied"],
  ["असंतुष्ट", "dissatisfied"],
  ["बहुत असंतुष्ट", "very dissatisfied"],
  ["सहमत", "agree"],
  ["असहमत", "disagree"],
]);
function normalize(s: string) {
  const text = s
    .trim()
    .normalize("NFC")
    .toLowerCase()
    .replace(/[.!।]+$/u, "")
    .replace(/\s+/gu, " ");
  return scaleLabels.get(text) ?? text;
}
function matchChoice(raw: string, options: string[], labels: (string[] | undefined)[]) {
  const matches = new Set<number>();
  for (const list of labels) {
    if (list?.length !== options.length) continue;
    list.forEach((label, index) => {
      if (normalize(label) === normalize(raw)) matches.add(index);
    });
  }
  const [index] = matches;
  return matches.size === 1 && index !== undefined ? (options[index] ?? raw) : raw;
}

// Translate only survey labels for unresolved, closed choices. Never include
// recordings, transcripts, captured replies or the reviewer's edits.
export function translatedDraft(
  survey: Survey,
  fields: Field[],
  initial: (string | null)[],
  spoken: string | null | undefined,
  signal: AbortSignal,
) {
  const target =
    languages.find((l) => l.toLowerCase() === spoken?.toLowerCase()) ?? languageFromCode(spoken);
  if (!target || target === survey.language) return;
  const pending = fields.filter((f, i) => unmatchedChoice(f, initial[i]) && f.options.length >= 2);
  if (!pending.length) return;
  const form: Form = {
    title: pending[0]?.options[0] ?? survey.title,
    language: survey.language,
    fields: pending.map((f) => ({ ...blank(f.text, f.id), kind: "single", options: f.options })),
  };
  return translateSurvey(form, target, signal).then((result) => {
    const translated = fields.map((f) => result.fields.find((item) => item.id === f.id)?.options);
    return fields.map((f, i) => {
      const options = translated[i];
      const value = initial[i] ?? null;
      if (!options || !value) return value;
      return matchChoice(value, f.options, [options]);
    });
  });
}
