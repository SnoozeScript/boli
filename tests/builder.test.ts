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
import { parseProposal, proposalRequest } from "../src/assistant";
import {
  type Answer,
  answerError,
  blank,
  type Field,
  formSchema,
  move,
  toDraft,
  toForm,
  visible,
} from "../src/builder";
import { assistant } from "../src/server/assistant";
import { agentQuestions, collectAnswers } from "../src/server/sarvam";

const water: Field = { ...blank("Do you fetch water?", "water"), kind: "yesno", required: true };
const minutes: Field = {
  ...blank("How many minutes?", "minutes"),
  kind: "number",
  min: 0,
  max: 600,
  rules: [{ source: "water", op: "equals", value: "Yes" }],
};
const delay: Field = {
  ...blank("What caused the delay?", "delay"),
  rules: [{ source: "minutes", op: "above", value: "30" }],
};
const form = formSchema.parse({
  title: "Water",
  language: "English",
  fields: [water, minutes, delay],
});
const survey = { ...toDraft(form), id: "test", fields: form.fields };

test("older surveys remain editable and simple call prompts stay compatible", () => {
  const old = { title: "Test", language: "English" as const, questions: ["A?", "B?"] };
  const draft = toDraft(toForm(old));
  expect(draft.questions).toEqual(old.questions);
  expect(agentQuestions({ ...draft, id: "test" })).toEqual(old.questions);
});
test("moving a question preserves rule references and prevents forward dependencies", () => {
  const other = blank("Why?", "other");
  const fields = [water, minutes, other];
  expect(move(fields, 0, 1)).toBe(fields);
  const moved = move(fields, 2, 0);
  expect(moved.map((f) => f.id)).toEqual(["other", "water", "minutes"]);
  expect(agentQuestions({ ...survey, fields: moved })[2]).toMatchObject({
    slot: "answer_3",
    askIf: { rules: [{ slot: "answer_2", op: "equals", value: "Yes" }] },
  });
});
test("validation blocks duplicate keys, broken rules, invalid choices and excess questions", () => {
  for (const fields of [
    [water, water],
    [minutes, water],
    [{ ...water, kind: "single", options: ["A", "a"] }],
    [water, { ...minutes, min: 1000 }],
    [water, { ...minutes, rules: [{ source: water.id, op: "equals", value: "Maybe" }] }],
    Array.from({ length: 11 }, (_, i) => blank("Question", String(i))),
  ]) {
    expect(formSchema.safeParse({ ...form, fields }).success).toBe(false);
  }
});
test("required, number, rating, phone, email and date answers are validated", () => {
  expect(answerError(water, "")).toBeTruthy();
  expect(answerError(minutes, "-2")).toBeTruthy();
  expect(answerError(minutes, "23")).toBe("");
  expect(answerError({ ...water, kind: "rating", max: 5 }, "6")).toBeTruthy();
  expect(answerError({ ...water, kind: "email" }, "wrong")).toBeTruthy();
  expect(answerError({ ...water, kind: "phone" }, "-------")).toBeTruthy();
  expect(answerError({ ...water, kind: "date" }, "2025-02-29")).toBeTruthy();
});
test("all and any conditions handle multiple selections, empty answers and numeric equality", () => {
  const multi: Field = { ...water, kind: "multiple", options: ["Tap", "Pump", "Well"] };
  const follow: Field = {
    ...delay,
    rules: [
      { source: "water", op: "equals", value: "Tap" },
      { source: "minutes", op: "equals", value: "30.0" },
    ],
  };
  const fields = [multi, { ...minutes, rules: [] }, follow];
  const answers = new Map<string, Answer>([["water", ["Pump", "Tap"]]]);
  expect(visible(follow, answers, fields)).toBe(false);
  expect(visible({ ...follow, match: "any" }, answers, fields)).toBe(true);
  expect(
    visible(
      { ...follow, rules: [{ source: "minutes", op: "differs", value: "30" }] },
      answers,
      fields,
    ),
  ).toBe(false);
  expect(
    visible({ ...follow, rules: [{ source: "minutes", op: "empty", value: "" }] }, answers, fields),
  ).toBe(true);
  answers.set("minutes", "30");
  expect(visible(follow, answers, fields)).toBe(true);
  expect(
    collectAnswers(
      { ...survey, fields },
      { answer_1: '["Tap","Pump"]', answer_2: "30", answer_3: "Delay" },
    ),
  ).toEqual(["Tap, Pump", "30", "Delay"]);
});
test("callbacks discard hidden answers without shifting later slots", () => {
  const variables = { answer_1: "No", answer_2: "45", answer_3: "Queue" };
  expect(collectAnswers(survey, variables)).toEqual(["No", null, null]);
  expect(collectAnswers(survey, { ...variables, answer_1: "Yes" })).toEqual(["Yes", "45", "Queue"]);
  expect(collectAnswers(survey, { ...variables, answer_1: "Yes", answer_2: "3" })).toEqual([
    "Yes",
    "3",
    null,
  ]);
});
test("AI accepts a blank starting point and rejects malformed or out-of-order proposals", () => {
  expect(
    proposalRequest.safeParse({
      current: { title: "", language: "Hindi", fields: [] },
      prompt: "Draft a survey",
    }).success,
  ).toBe(true);
  expect(() => parseProposal(JSON.stringify(form), "Hindi")).toThrow();
  expect(() => parseProposal(JSON.stringify({ ...form, fields: [minutes] }), "English")).toThrow();
  expect(() => parseProposal("not a proposal", "English")).toThrow();
});
test("server drafting checks access, strips private fields, validates proposals and throttles requests", async () => {
  let count = 0;
  const input = proposalRequest.parse({
    current: { ...survey, ownerId: "private" },
    prompt: "Add a question",
    calls: ["private"],
  });
  const mock = async (_: unknown, init?: RequestInit) => {
    count++;
    const body = JSON.parse(String(init?.body));
    expect(body.store).toBe(false);
    expect(body.input).not.toContain("private");
    return Response.json({
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(form) }] }],
    });
  };
  expect(assistant({})).toBeUndefined();
  const provider = assistant(
    { BOLI_AI_API_KEY: "test", BOLI_AI_USER_IDS: "owner" },
    mock as typeof fetch,
  );
  if (!provider) throw new Error("No provider");
  expect(provider.enabled("other")).toBe(false);
  await expect(provider.propose("other", input)).rejects.toThrow();
  expect(await provider.propose("owner", input)).toEqual(form);
  expect(await provider.propose("owner", input)).toBeNull();
  expect(count).toBe(1);
});
