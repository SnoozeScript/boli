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
import {
  type Answer,
  answerError,
  blank,
  cloneBlock,
  displayAnswer,
  type Field,
  formSchema,
  makeSection,
  move,
  phoneCompatible,
  requiredNow,
  toDraft,
  types,
  visible,
  walk,
} from "../src/builder";
import { agentQuestions, collectAnswers } from "../src/server/sarvam";
import { translateForm } from "../src/server/translate";
import { withType } from "../src/web/builder/Question";
import { readList } from "../src/web/builder/Settings";

const input = (id: string, kind: Field["kind"], patch: Partial<Field> = {}): Field => ({
  ...withType(blank(id, id), kind),
  ...patch,
});
const survey = (fields: Field[]) => ({ title: "Trial", language: "English" as const, fields });
const yes = { source: "bus", op: "equals" as const, value: "Yes" };
const bus = input("bus", "yesno", {
  routes: [{ to: "end", match: "all", rules: [{ ...yes, value: "No" }] }],
});
const count = input("days", "integer", { min: 0, requiredIf: { match: "all", rules: [yes] } });
const end = input("end", "text");
test("flow traversal and call results use the same ordered, forward-only jumps", () => {
  const form = formSchema.parse(survey([bus, count, end]));
  expect(walk(form.fields, new Map([["bus", "No"]])).current?.id).toBe("end");
  expect(walk(form.fields, new Map([["bus", "Yes"]])).current?.id).toBe("days");
  expect(move(form.fields, 2, 0)).toBe(form.fields);
  expect(
    collectAnswers(toDraft(form) as { fields: Field[]; questions: string[] }, {
      answer_1: "No",
      answer_2: "100",
      answer_3: "OK",
    }),
  ).toEqual(["No", null, "OK"]);
  expect(agentQuestions({ ...toDraft(form), id: "s" })[0]).toMatchObject({
    routes: [{ to: "answer_3", rules: [{ slot: "answer_1", value: "No" }] }],
  });
  const stop = {
    ...bus,
    routes: [...(bus.routes ?? []), { to: "@end", match: "all" as const, rules: [] }],
  };
  expect(walk([stop, count, end], new Map([["bus", "Yes"]])).current).toBeUndefined();
  expect(formSchema.safeParse(survey([end, stop])).success).toBe(false);
  expect(
    formSchema.safeParse(survey([{ ...stop, routes: stop.routes.toReversed() }, end])).success,
  ).toBe(false);
});
test("grouped all/any, required answers, validation messages and earlier comparisons", () => {
  const fare = input("fare", "decimal", {
    rules: [yes],
    groups: [
      {
        match: "any",
        rules: [
          { source: "days", op: "between", value: "1", upper: "4" },
          { source: "days", op: "gte", value: "10" },
        ],
      },
    ],
    checks: [{ source: "fare", op: "lte", value: "", reference: "days" }],
    invalidMessage: "Try a smaller amount",
  });
  const { fields } = formSchema.parse(survey([bus, count, fare, end]));
  const answers = new Map<string, Answer>([
    ["bus", "Yes"],
    ["days", "4"],
  ]);
  expect(requiredNow(count, answers, fields)).toBe(true);
  expect(visible(fare, answers, fields)).toBe(true);
  expect(answerError(fare, "4.1", answers, fields)).toBe("Try a smaller amount");
  expect(answerError(fare, "4", answers, fields)).toBe("");
  answers.set("days", "8");
  expect(visible(fare, answers, fields)).toBe(false);
  answers.set("days", "10");
  expect(visible(fare, answers, fields)).toBe(true);
  answers.set("bus", "No");
  expect(visible(fare, answers, fields)).toBe(false);
});
test("automatic steps are derived locally and repeated fields use their own IDs", () => {
  const fixed = input("code", "hidden", { defaultValue: "Area 5" });
  const a = input("a", "decimal"),
    b = input("b", "integer");
  const total = input("total", "calculate", { calculation: { fn: "sum", sources: ["a", "b"] } });
  const last = input("large", "acknowledge", {
    rules: [{ source: "total", op: "gte", value: "8" }],
  });
  const { fields } = formSchema.parse(survey([fixed, a, b, total, last]));
  const answers = new Map([
    ["a", "2.5"],
    ["b", "6"],
    ["total", "0"],
  ]);
  const state = walk(fields, answers);
  expect(state.current?.id).toBe("large");
  expect(state.answers.get("code")).toBe("Area 5");
  expect(state.answers.get("total")).toBe("8.5");
  const copy = cloneBlock(fields, "B");
  expect(copy[3]?.calculation?.sources).toEqual(copy.slice(1, 3).map((f) => f.id));
  expect(copy[4]?.rules[0]?.source).toBe(copy[3]?.id);
  expect(formSchema.safeParse(survey([...fields, ...copy])).success).toBe(true);
  expect(
    collectAnswers(
      { fields, questions: fields.map((f) => f.text) },
      { answer_1: "ignored", answer_2: "2.5", answer_3: "6", answer_4: "999" },
    ),
  ).toEqual(["Area 5", "2.5", "6", "8.5", null]);
});
test("all field types survive validation, including constraints for typed inputs", () => {
  for (const kind of Object.keys(types) as Field["kind"][]) {
    const f = input("x", kind);
    if (f.options.length) f.options = ["A", "B"];
    if (f.rows) f.rows = ["One", "Two"];
    if (kind === "hidden") f.defaultValue = "Fixed";
    if (kind === "calculate") f.calculation = { fn: "count", sources: ["first"] };
    expect(formSchema.parse(survey([input("first", "text"), f])).fields[1]?.kind).toBe(kind);
  }
  const invalid: [Field["kind"], string][] = [
    ["integer", "1.5"],
    ["decimal", "0x10"],
    ["percentage", "101"],
    ["time", "25:01"],
    ["datetime", "2024-02-30T10:00"],
    ["counter", "-1"],
    ["bearing", "361"],
    ["url", "file:///tmp"],
    ["acknowledge", "No"],
  ];
  for (const [kind, value] of invalid) expect(answerError(input("n", kind), value)).toBeTruthy();
  expect(answerError(input("x", "range", { step: 2 }), "5")).toBeTruthy();
  expect(answerError(input("x", "range", { step: 0.1 }), "0.3")).toBe("");
  expect(answerError(input("x", "datetime"), "2024-02-29T08:11")).toBe("");
});
test("rank, matrix, multiselect and choice file handling", () => {
  const options = readList('name,label\na,"Bus, local"\nb,Train', false);
  expect(options).toEqual(["Bus, local", "Train"]);
  expect(() => readList("A\na", false)).toThrow();
  const rank = input("rank", "rank", { options });
  const matrix = input("m", "matrix", { options, rows: ["Work", "Home"] });
  expect(answerError(rank, ["Train", "Train"])).toBeTruthy();
  expect(answerError(rank, ["Train"])).toBeTruthy();
  expect(answerError(matrix, ["Train", "Train"])).toBe("");
  expect(displayAnswer(matrix, ["Train", "Train"])).toContain("Home · Train");
  const multi = input("choices", "multiple", { options });
  const check = input("next", "text", {
    rules: [{ source: "choices", op: "allOf", values: options, value: "" }],
  });
  expect(visible(check, new Map([["choices", options]]), [multi, check])).toBe(true);
  expect(visible(check, new Map([["choices", ["Train"]]]), [multi, check])).toBe(false);
});
test("translation keeps links, validation checks and grouped choice conditions aligned", async () => {
  const mode = input("mode", "single", {
    options: ["Train", "Bus"],
    routes: [
      { to: "@end", match: "all", rules: [{ source: "mode", op: "equals", value: "Train" }] },
    ],
  });
  const f = input("other", "long", {
    groups: [
      { match: "any", rules: [{ source: "mode", op: "anyOf", value: "", values: ["Bus"] }] },
    ],
    checks: [{ source: "other", op: "minLength", value: "10" }],
  });
  const translated = await translateForm(survey([mode, f]), "Hindi", async (body) => ({
    translated_text: `T ${(body as { input: string }).input}`,
  }));
  expect(translated.fields[0]?.routes?.[0]?.rules[0]?.value).toBe("T Train");
  expect(translated.fields[1]?.groups?.[0]?.rules[0]?.values).toEqual(["T Bus"]);
  expect(translated.fields[1]?.checks?.[0]?.value).toBe("10");
});
test("capture-only fields cannot be created or used in phone surveys", () => {
  for (const kind of [
    "barcode",
    "bearing",
    "image",
    "audio",
    "video",
    "signature",
    "drawing",
    "file",
    "geopoint",
    "geotrace",
    "geoshape",
  ] as const) {
    const fields = [end, input("capture", kind)];
    expect(phoneCompatible(fields)).toBe(false);
    expect(formSchema.safeParse(survey(fields)).success).toBe(false);
  }
});

test("repeat groups gate each copy with an earlier count and preserve local skip rules", () => {
  const people = input("people", "integer");
  const item = input("item", "text");
  const fields = [people, ...makeSection([item], "Member", 3, undefined, people.id)];
  expect(formSchema.safeParse(survey(fields)).success).toBe(true);
  const state = walk(
    fields,
    new Map([
      ["people", "1"],
      ["item", "Member one"],
    ]),
  );
  expect(state.current).toBeUndefined();
  expect(state.answers.size).toBe(2);
  const blocked = [
    bus,
    ...makeSection([count], "Transport", 1, { match: "all", rules: [yes] }),
    end,
  ];
  expect(visible(blocked[1] ?? end, new Map([["bus", "No"]]), blocked)).toBe(false);
});

test("translates every prompt and built-in option while retaining canonical branch values", async () => {
  const sent = new Set<string>();
  const source = survey([
    {
      ...bus,
      section: "Travel",
      guidance: "Speak slowly",
      requiredMessage: "Please choose",
      invalidMessage: "Check your reply",
      hint: "In the past week",
    },
    count,
    end,
  ]);
  const translated = await translateForm(source, "Hindi", async (input) => {
    const text = (input as { input: string }).input;
    sent.add(text);
    return { translated_text: `T ${text}` };
  });
  for (const item of [
    "Trial",
    "Travel",
    "Speak slowly",
    "Please choose",
    "Check your reply",
    "In the past week",
    "bus",
    "Yes",
    "No",
    "days",
    "end",
  ])
    expect(sent.has(item)).toBe(true);
  expect(translated.fields[0]?.spokenOptions).toEqual(["T Yes", "T No"]);
  expect(translated.fields[0]?.routes?.[0]?.rules[0]?.value).toBe("No");
  expect(
    collectAnswers(
      { ...translated, questions: translated.fields.map((f) => f.text) },
      { answer_1: "T No", answer_2: "5", answer_3: "Done" },
    ),
  ).toEqual(["No", null, "Done"]);
});

test("native callback numbers, booleans and arrays survive validation and skip logic", () => {
  const fields = [bus, count, input("end", "multiple", { options: ["A", "B"] })];
  const payload = { fields, questions: fields.map((f) => f.text) };
  expect(collectAnswers(payload, { answer_1: true, answer_2: 0, answer_3: ["A", "B"] })).toEqual([
    "Yes",
    "0",
    "A, B",
  ]);
  expect(collectAnswers(payload, { answer_1: false, answer_2: 50, answer_3: ["Invalid"] })).toEqual(
    ["No", null, null],
  );
});
