import { expect, test } from "bun:test";
import { formSchema, toForm, walk } from "../src/builder";
import { templateLanguages as languages } from "../src/shared";
import { example } from "../src/web/example";

test("every sample language has three distinct digital skills questions", () => {
  const prompts = new Set<string>();
  for (const language of languages) {
    const survey = example(language);
    expect(survey.title).toBe("Digital skills");
    expect(survey.questions).toHaveLength(3);
    expect(new Set(survey.questions).size).toBe(3);
    expect(survey.questions.every((question) => question.trim().length > 0)).toBe(true);
    prompts.add(survey.questions.join(" "));
  }
  expect(prompts.size).toBe(languages.length);
});

test("every language skips the usage follow-up for first-time users and asks everyone about skills", () => {
  for (const language of languages) {
    const survey = example(language);
    const { fields } = formSchema.parse(toForm(survey));
    const current = (...answers: string[]) =>
      walk(fields, new Map(answers.map((value, i) => [`q${i + 1}`, value]))).current?.text;
    expect(current()).toBe(survey.questions[0]);
    expect(current("No")).toBe(survey.questions[2]);
    expect(current("Yes")).toBe(survey.questions[1]);
    expect(current("Yes", "To check the weather.")).toBe(survey.questions[2]);
  }
});
