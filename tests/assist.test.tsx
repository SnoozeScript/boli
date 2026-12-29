/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { expect, test } from "bun:test";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { discussion, proposalRequest } from "../src/assistant";
import { blank, type Form } from "../src/builder";
import { Assist, attachmentPrompt, ReviewDraft, readBrief } from "../src/web/builder/Assist";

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
  expect(html).toContain('<bdi title="Chat">Chat</bdi>');
  expect(html).not.toContain("<dialog");
  expect(html).not.toContain("Untitled survey");
  for (const label of [
    "New chat",
    "Expand assistant",
    "Close assistant",
    "Attach survey brief",
    "Assistant mode",
    "Choose model and thinking level",
    "Message assistant",
  ]) {
    expect(html).toContain(`aria-label="${label}"`);
  }
  expect(html).toContain('data-value="auto"');
  expect(html).toContain("Question writer");
  expect(html).toContain("assistant · models.example.com");
  expect(html).toContain('href="#models"');
});

test("the builder composer shows the survey title regardless of the selected question", () => {
  const view = { page: "Builder", layout: "questions", inspector: "tools" } as const;
  for (const selectedQuestionId of [undefined, ...survey.fields.map((field) => field.id)]) {
    const html = render({ remote: "Custom", view: { ...view, selectedQuestionId } });
    expect(html).toContain('class="sa-focus" title="Water access">Water access</small>');
    expect(html).not.toMatch(/Q[12] ·|Did you get water today|How long did you wait/);
  }
  const untitled = render({
    remote: "Custom",
    form: { ...survey, title: "   " },
    view: { ...view, selectedQuestionId: first.id },
  });
  expect(untitled).toContain('class="sa-focus" title="Untitled survey">Untitled survey</small>');
});

test("the composer combines model and thinking controls with optional data access", () => {
  const target = {
    profile: null,
    model: "deepseekv4.1-flash-1214",
    provider: "sarvam",
    endpoint: null,
  } as const;
  const route = { remote: target.model, target, binding: {} };
  const html = render({
    pageLabel: "Dashboard",
    routes: { auto: route, chat: route, draft: route },
    modelChoices: [
      { id: "one", name: "Primary" },
      { id: "two", name: "Secondary" },
    ],
    effort: "high",
    onEffortChange: () => {},
    onModelChange: () => {},
  });
  const [header, conversation] = html.split('role="log"');
  expect(header).not.toContain("Assistant settings");
  expect(header).not.toContain("Assistant model");
  expect(html).not.toContain("Messages and workspace data go to");
  expect(conversation).toContain("What’s on your mind?");
  expect(conversation).toContain('aria-label="Message assistant"');
  expect(conversation).toContain('aria-label="Assistant mode"');
  expect(conversation).toContain('aria-label="Choose model and thinking level"');
  expect(conversation).toContain("<legend>Thinking</legend>");
  expect(conversation).toContain('aria-pressed="true">High');
  expect(conversation).toContain(">Max</button>");
  expect(conversation).toContain("<summary>Data access</summary>");
  expect(conversation).not.toContain("Sharing answers");
});

test("saved chats render historical survey context and become read-only if the model is missing", () => {
  const saved = {
    id: "one",
    title: "First",
    version: 1,
    mode: "chat" as const,
    selection: null,
    target: { profile: null, model: "old", provider: "default" as const, endpoint: null },
    updatedAt: "2026-01-01",
    turns: [
      {
        prompt: "Start here",
        content: "First reply",
        location: { page: "Builder" as const, title: "Water access", question: 1 },
      },
      {
        prompt: "My earlier prompt",
        content: "**Earlier reply** <tag>",
        location: { page: "Builder" as const, title: "Water access", question: 2 },
      },
    ],
  };
  const html = render({
    pageLabel: "Responses",
    saved,
    activeChat: saved.id,
    loadChat: () => {},
    locked: true,
  });
  expect(html.match(/class="sa-location">Water access<\/small>/g)).toHaveLength(1);
  expect(html).not.toMatch(/Q[12]|Builder · Water access/);
  expect(html).toContain("<b>Earlier reply</b> &lt;tag&gt;");
  expect(html).toContain("Now · Responses");
  expect(html).toContain('<bdi title="First">First</bdi>');
  expect(html).toContain("Chat history");
  expect(html).toContain("New chat");
  expect(html).not.toContain("Send message");
});

test("a configured model is required and model selection is available even without a default", () => {
  const html = render({ pageLabel: "Responses", expanded: true });
  expect(html).not.toContain("Untitled survey");
  expect(html).toContain("Set up AI models");
  expect(html).toContain("Collapse assistant");
  expect(html).not.toContain("Message assistant");
  expect(html).not.toContain("Send message");
  expect(html).not.toContain("Built-in guide");
  const saved = render({
    modelChoices: [{ id: "custom", name: "My model" }],
    onModelChange: () => {},
  });
  expect(saved).toContain('aria-label="Assistant model"');
  expect(saved).toContain("Select a saved model");
});

test("response detail sharing is off by default and a full-screen panel cannot expand", () => {
  const html = render({
    remote: "Custom",
    pageLabel: "Responses",
    onExpand: undefined,
    suggestions: ["Summarize recent tests"],
  });
  expect(html).toContain("Summarize recent tests");
  expect(html).toContain("Include individual answers");
  expect(html).not.toContain("checked");
  expect(html).not.toContain("Expand assistant");
});

test("briefs accept text in the survey language, reject binary or oversized input and preserve the request", async () => {
  const file = new File(["पानी की उपलब्धता"], "brief.md");
  const brief = await readBrief(file);
  expect(brief.text).toBe("पानी की उपलब्धता");
  expect(attachmentPrompt("auto")).toContain("skip logic");
  expect(attachmentPrompt("chat")).toContain("Summarize");
  expect((await readBrief(new File(["a".repeat(24000)], "notes.csv"))).text.length).toBe(24000);
  expect((await readBrief(new File(["Water"], "request.TXT"))).text).toBe("Water");
  for (const invalid of [
    new File(["body"], "doc.pdf"),
    new File(["\0"], "broken.txt"),
    new File(["x".repeat(24001)], "large.md"),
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

test("review shows the source, removals and edits before opening a copy", () => {
  const draft = { ...survey, title: "A copy", fields: [{ ...first, text: "Is water available?" }] };
  const html = renderToStaticMarkup(
    <ReviewDraft
      draft={draft}
      source={survey}
      changed={false}
      open={true}
      apply={() => {}}
      discard={() => {}}
    />,
  );
  expect(html).toContain("Editing Water access");
  expect(html).toContain("Edited");
  expect(html).toContain("Questions to remove");
  expect(html).toContain("How long did you wait?");
  expect(html).toContain("separate copy");
});

test("suggestions respect the assistant mode and the open questionnaire", () => {
  const remote = "model";
  const read = render({ remote, initialMode: "chat", pageLabel: "Dashboard" });
  expect(read).toContain("Which surveys have responses?");
  expect(read).not.toContain("Draft a short feedback survey");
  const edit = render({ remote, initialMode: "draft" });
  expect(edit).toContain("Add a closing thank-you");
  expect(edit).not.toContain("How do I test the call?");
  const fresh = render({
    remote,
    initialMode: "draft",
    form: { language: "English", title: "", fields: [blank()] },
  });
  expect(fresh).not.toContain("Untitled survey");
  expect(fresh).toContain("Plan a community digital skills program");
});

test("documents are separate from the prompt with a hard limit in both assistant modes", () => {
  const document = "sample text ".repeat(1900);
  const input = {
    document,
    current: survey,
    prompt: "Build a survey",
    messages: [{ role: "user", content: "Review this document" }],
  };
  for (const schema of [proposalRequest, discussion]) {
    expect(schema.safeParse(input).success).toBe(true);
    expect(schema.safeParse({ ...input, document: "x".repeat(24001) }).success).toBe(false);
  }
  expect(render({ remote: "Custom" })).toContain('accept=".pdf,.docx,.txt,.md,.csv"');
});

test("review distinguishes the source language and the next translation step", () => {
  const html = renderToStaticMarkup(
    <ReviewDraft
      draft={survey}
      source={survey}
      target="Telugu"
      open={false}
      changed={false}
      apply={() => {}}
      discard={() => {}}
    />,
  );
  expect(html).toContain("English → Translate to Telugu");
  expect(html).toContain("Apply draft → Translate");
});
