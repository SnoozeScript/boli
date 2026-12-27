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
import { formSchema } from "../src/builder";
import { editDraft } from "../src/server/assistant-actions";

const source = formSchema.parse({
  language: "English",
  title: "Water",
  fields: [
    { id: "supply", text: "Did you get water?", kind: "yesno", required: true },
    {
      id: "delay",
      text: "How long did it take?",
      kind: "integer",
      min: 0,
      max: 90,
      rules: [{ source: "supply", op: "equals", value: "Yes" }],
    },
    { id: "notes", text: "Any comments?", kind: "long" },
  ],
});

test("apply edits, additions and ordering as a single proposal without mutating the source", () => {
  const result = editDraft(source, {
    surveyId: "current",
    fields: [
      { id: "delay", text: "How many minutes did you wait?", max: null },
      {
        id: "why",
        text: "What went wrong?",
        kind: "long",
        rules: [{ source: "supply", op: "equals", value: "No" }],
      },
    ],
    order: ["supply", "why", "delay", "notes"],
  });
  expect(result.draft?.fields.map((f) => f.id)).toEqual(["supply", "why", "delay", "notes"]);
  expect(result.draft?.fields[2]).toMatchObject({
    text: "How many minutes did you wait?",
    min: 0,
    rules: source.fields[1]?.rules,
  });
  expect(result.draft?.fields[2]).not.toHaveProperty("max");
  expect(source.fields[1]?.max).toBe(90);
  expect(result.draft?.fields[3]).toEqual(source.fields[2]);
});

test("reject ambiguous or incomplete proposals and require valid links after reordering", () => {
  for (const patch of [
    { order: ["delay", "supply", "notes"] },
    { order: ["supply", "delay", "delay"] },
    { remove: ["supply"] },
    { remove: ["notes"], fields: [{ id: "notes", text: "new wording" }] },
    { fields: [{ id: "notes", question: "typo" }] },
    { title: source.title },
  ]) {
    const result = editDraft(source, { surveyId: "current", ...patch });
    expect(result.error).toBeTruthy();
    expect(result.draft).toBeUndefined();
  }
});

test("wording patches preserve conditions, options, required flags and optional settings", () => {
  const form = formSchema.parse({
    ...source,
    fields: [
      { ...source.fields[0], spokenOptions: ["Yes, I did", "No, I did not"] },
      {
        ...source.fields[1],
        kind: "single",
        max: undefined,
        min: undefined,
        required: true,
        options: ["Now", "Later"],
        match: "any",
        hint: "Read both options",
        section: "Timing",
        guidance: "Pause",
        requiredMessage: "Please answer",
        invalidMessage: "Choose a time",
        routes: [
          { to: "@end", match: "all", rules: [{ source: "delay", op: "equals", value: "Later" }] },
        ],
      },
      source.fields[2],
    ],
  });
  const result = editDraft(form, { surveyId: "current", fields: [{ id: "delay", text: "When?" }] });
  const original = form.fields[1];
  if (!original) throw new Error("Missing choice question");
  expect(result.draft?.fields[1]).toEqual({ ...original, text: "When?" });
  expect(result.draft?.fields[0]).toEqual(form.fields[0]);
  expect(form.fields[1]?.text).toBe("How long did it take?");
});

test("malformed nested rules never become unconditional skip routes", () => {
  const rule = { source: "supply", op: "equals", value: "No" };
  const gate = { rules: [rule], match: "all" };
  for (const addition of [
    { routes: [{ to: "@end", match: "all", rules: [], condition: rule }] },
    { routes: [{ to: "@end", match: "all", rules: [{ ...rule, comparison: "Yes" }] }] },
    { groups: [{ ...gate, unless: true }] },
    { requiredIf: { ...gate, when: "No" } },
    { sectionIf: { ...gate, otherwise: true } },
    { rules: [{ ...rule, sourceId: "delay" }] },
    { checks: [{ ...rule, source: "notes", except: true }] },
    {
      calculation: { fn: "count", sources: ["supply"], formula: "undocumented" },
      kind: "calculate",
    },
  ]) {
    const result = editDraft(source, {
      surveyId: "current",
      fields: [{ id: "notes", ...addition }],
    });
    expect(result.draft).toBeUndefined();
    expect(result.error).toContain("Unrecognized key");
  }
});

test("refuse to drop unrecognized saved metadata while staging a different edit", () => {
  const existing = { ...source, fields: source.fields.map((f) => ({ ...f, futureOption: true })) };
  const result = editDraft(existing, { surveyId: "current", title: "New title" });
  expect(result.error).toContain("futureOption");
  expect(result.draft).toBeUndefined();
});

test("insertAfter preserves downstream order and rejects ambiguous or missing anchors", () => {
  const fields = [
    { id: "extra", kind: "text", text: "Where?" },
    { id: "reason", text: "Why?", kind: "long" },
  ];
  const input = { surveyId: "current", fields, insertAfter: "supply" };
  expect(editDraft(source, input).draft?.fields.map((f) => f.id)).toEqual([
    "supply",
    "extra",
    "reason",
    "delay",
    "notes",
  ]);
  expect(editDraft(source, { ...input, insertAfter: "@start" }).draft?.fields[0]?.id).toBe("extra");
  expect(editDraft(source, { ...input, order: ["extra"] }).error).toBeTruthy();
  expect(editDraft(source, { ...input, insertAfter: "unknown" }).error).toBeTruthy();
  expect(
    editDraft(source, { surveyId: "current", fields: [{ id: "notes", text: "[redacted]" }] }).error,
  ).toBeTruthy();
});
