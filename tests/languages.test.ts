import { expect, test } from "bun:test";
import { languages } from "../src/shared";
import { example, samples } from "../src/web/example";

test("every selectable language has a complete practice survey and a distinct voice locale", () => {
  const locales = new Set<string>();
  for (const language of languages) {
    const survey = example(language);
    expect(survey.questions.length).toBe(3);
    expect(survey.questions.every((question) => question.trim().length > 0)).toBe(true);
    locales.add(samples[language][0]);
  }
  expect(locales.size).toBe(languages.length);
});
