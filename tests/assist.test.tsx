import { expect, test } from "bun:test";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { blank, type Form } from "../src/builder";
import {
  Assist,
  assistantMode,
  ReviewDraft,
  readBrief,
  withBrief,
} from "../src/web/builder/Assist";
import { guide } from "../src/web/guide";

const first = { ...blank("Did you get water today?"), kind: "yesno" as const };
const survey: Form = {
  title: "Water access",
  language: "English",
  fields: [
    first,
    {
      ...blank("How long did you wait?"),
      rules: [{ source: first.id, op: "equals", value: "Yes" }],
    },
  ],
};

function render(options: Partial<ComponentProps<typeof Assist>> = {}) {
  return renderToStaticMarkup(
    <Assist
      form={survey}
      close={() => {}}
      apply={() => {}}
      expanded={false}
      onExpand={() => {}}
      generate={async () => survey}
      chat={async () => ({ content: "Reply" })}
      {...options}
    />,
  );
}

test("survey assistant is an inline panel with composer and disclosed model", () => {
  const html = render({
    remote: "assistant · models.example.com",
    modelChoices: [
      { id: "chat", name: "Survey chat" },
      { id: "writer", name: "Question writer" },
    ],
    onModelChange: () => {},
    selectedModel: "chat",
  });
  expect(html).not.toContain("<dialog");
  expect(html).toContain("On Survey");
  for (const label of [
    "New chat",
    "Expand assistant",
    "Close assistant",
    "Attach survey brief",
    "Assistant mode",
    "Assistant model",
    "Message assistant",
  ]) {
    expect(html).toContain(`aria-label="${label}"`);
  }
  expect(html).toContain('value="auto" selected=""');
  expect(html).toContain("Question writer");
  expect(html).toContain("Survey and messages go to assistant · models.example.com");
  expect(html).toContain('href="#models"');
});

test("dashboard prompts and guide stay available without suggesting an external model is connected", () => {
  const html = render({
    pageLabel: "Responses",
    suggestions: ["How do I filter responses?"],
    expanded: true,
    localHelp: () => "Guide",
  });
  expect(html).toContain("On Responses");
  expect(html).toContain("How do I filter responses?");
  expect(html).toContain("Built-in guide");
  expect(html).toContain("Collapse assistant");
  expect(html).toContain('value="draft" disabled=""');
});

test("automatic mode separates changes from questions and supports explicit multilingual drafts", () => {
  expect(assistantMode("auto", "How do I add skip logic?", false)).toBe("chat");
  expect(assistantMode("auto", "Could you please draft a survey?", false)).toBe("draft");
  expect(assistantMode("auto", "", true)).toBe("draft");
  expect(assistantMode("chat", "Draft a survey", false)).toBe("chat");
  expect(assistantMode("draft", "एक सर्वेक्षण बनाएं", false)).toBe("draft");
});

test("briefs accept text in the survey language, reject binary or oversized input and preserve the request", async () => {
  const file = new File(["पानी की उपलब्धता"], "brief.md");
  const brief = await readBrief(file);
  expect(withBrief("Make three questions", brief)).toBe(
    "Make three questions\n\nSurvey brief\nपानी की उपलब्धता",
  );
  expect((await readBrief(new File(["Water"], "request.TXT"))).text).toBe("Water");
  for (const invalid of [
    new File(["body"], "doc.pdf"),
    new File(["\0"], "broken.txt"),
    new File(["x".repeat(1601)], "large.md"),
  ]) {
    await expect(readBrief(invalid)).rejects.toThrow();
  }
});

test("review identifies conditions, distinguishes dashboard drafts and blocks stale replacements", () => {
  const view = (changed: boolean, open: boolean) =>
    renderToStaticMarkup(
      <ReviewDraft
        draft={survey}
        changed={changed}
        open={open}
        discard={() => {}}
        apply={() => {}}
      />,
    );
  expect(view(false, true)).toContain("Open in builder");
  expect(view(false, false)).toContain("Ask when Q1 is Yes");
  expect(view(true, false)).toContain('disabled="">Apply draft');
});

test("offline guide reviews only the draft and has page-specific help", () => {
  expect(guide("Builder", survey, "Review my survey")).toContain("1 with conditions");
  expect(guide("Builder", survey, "How do I test the call?")).toContain("Test with text");
  expect(guide("Surveys", survey, "How do I add skip logic?")).toContain("Ask if");
  expect(guide("AI models", survey, "Can I add a custom endpoint?")).toContain("HTTPS");
  expect(guide("Responses", survey, "Where are my test responses?")).toContain("Test runs");
  expect(guide("Dashboard", survey, "What should I check before calling?")).toContain("consent");
  expect(guide("Dashboard", survey, "What is here?")).not.toContain(survey.title);
});
