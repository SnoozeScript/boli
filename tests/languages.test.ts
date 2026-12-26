import { expect, test } from "bun:test";
import { templateLanguages as languages } from "../src/shared";
import { example } from "../src/web/example";

test("every sample language has three distinct workshop questions", () => {
  const prompts = new Set<string>();
  for (const language of languages) {
    const survey = example(language);
    expect(survey.title).toBe("Skills workshop");
    expect(survey.questions).toHaveLength(3);
    expect(new Set(survey.questions).size).toBe(3);
    expect(survey.questions.every((question) => question.trim().length > 0)).toBe(true);
    prompts.add(survey.questions.join(" "));
  }
  expect(prompts.size).toBe(languages.length);
});
