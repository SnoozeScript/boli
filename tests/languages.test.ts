import { expect, test } from "bun:test";
import { templateLanguages as languages } from "../src/shared";
import { example } from "../src/web/example";

test("every built-in template language has a complete, distinct water access template", () => {
  const prompts = new Set<string>();
  for (const language of languages) {
    const survey = example(language);
    expect(survey.questions.length).toBe(3);
    expect(survey.questions.every((question) => question.trim().length > 0)).toBe(true);
    prompts.add(survey.questions.join(" "));
  }
  expect(prompts.size).toBe(languages.length);
});
