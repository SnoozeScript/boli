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
import { blank, type Field } from "../src/builder";
import { collectAnswers, resultSchema } from "../src/server/sarvam";

const consent: Field = {
  ...blank("May we continue?", "consent"),
  kind: "yesno",
  routes: [{ to: "@end", match: "all", rules: [{ source: "consent", op: "equals", value: "No" }] }],
};
const fields: Field[] = [
  consent,
  { ...blank("Did you take a bus?", "bus"), kind: "yesno" },
  {
    ...blank("Minutes waited?", "wait"),
    kind: "integer",
    rules: [{ source: "bus", op: "equals", value: "Yes" }],
  },
  { ...blank("Rate the service", "rating"), kind: "rating", max: 5 },
  {
    ...blank("What could improve?", "feedback"),
    rules: [{ source: "rating", op: "below", value: "4" }],
  },
];
const survey = { fields, questions: fields.map((f) => f.text) };
const legacy = { answer_1: "No", answer_2: "4" };
const corrected = JSON.stringify({ answer_1: "Yes", answer_2: "No", answer_4: "4" });
const empty = [null, null, null, null, null];

test("a contradiction after an explicit end never saves a false refusal or guesses missing answers", () => {
  for (const later of ["4", 4, 0, false, ["A"]]) {
    expect(collectAnswers(survey, { ...legacy, answer_2: later })).toEqual(empty);
  }
  expect(
    collectAnswers(survey, { answer_1: "No", answer_2: "  ", answer_3: null, answer_4: [] }),
  ).toEqual(["No", null, null, null, null]);
  expect(collectAnswers(survey, { answer_1: "Yes" })).toEqual(["Yes", null, null, null, null]);
  const prefix = [blank("Village?", "village"), ...fields];
  expect(
    collectAnswers(
      { fields: prefix, questions: prefix.map((f) => f.text) },
      { answer_1: "Town", answer_2: "No", answer_3: "4" },
    ),
  ).toEqual(["Town", ...empty]);
});

test("sparse JSON uses exact slots without inheriting old skipped or unanswered variables", () => {
  const mixed = { ...legacy, answer_3: "55", answer_5: "Old note", survey_answers: corrected };
  expect(collectAnswers(survey, mixed)).toEqual(["Yes", "No", null, "4", null]);
  expect(collectAnswers(survey, { ...mixed, survey_answers: '{"answer_1":"No"}' })).toEqual([
    "No",
    null,
    null,
    null,
    null,
  ]);
  expect(
    collectAnswers(survey, {
      ...mixed,
      survey_answers: '{"answer_1":"Yes","answer_2":"No","answer_4":"3","answer_5":"More buses"}',
    }),
  ).toEqual(["Yes", "No", null, "3", "More buses"]);
});

test("invalid, blank and empty extractions suppress legacy answers for both survey formats", () => {
  for (const survey_answers of [
    null,
    undefined,
    {},
    "",
    "  ",
    "broken",
    "{}",
    "null",
    "[]",
    "false",
    '{"answer_1":{}}',
    '{"answer_1":"Yes","answer_6":"4"}',
    '{"answer_1":"Yes","other":"4"}',
  ]) {
    const variables = { answer_1: "Yes", survey_answers };
    expect(collectAnswers(survey, variables)).toEqual(empty);
    expect(collectAnswers({ ...survey, fields: null }, variables)).toEqual(empty);
  }
  expect(collectAnswers({ ...survey, fields: null }, { survey_answers: corrected })).toEqual([
    "Yes",
    "No",
    null,
    "4",
    null,
  ]);
});

test("direct callbacks prioritize output variables like campaign callbacks", () => {
  const payload = {
    attempt_id: "fake",
    status: "connected",
    webhook_config: { metadata: { token: "a".repeat(64) } },
    final_agent_variables: { ...legacy, survey_answers: "{}" },
    output_agent_variables: { survey_answers: corrected },
  };
  const data = resultSchema.parse(payload);
  expect(collectAnswers(survey, data.final_agent_variables)).toEqual([
    "Yes",
    "No",
    null,
    "4",
    null,
  ]);
  const malformed = resultSchema.parse({
    ...payload,
    final_agent_variables: { answer_1: "Yes", survey_answers: corrected },
    output_agent_variables: { survey_answers: "" },
  });
  expect(collectAnswers(survey, malformed.final_agent_variables)).toEqual(empty);
});

test("JSON retains localized answers and list selections in their original slots", () => {
  const fields: Field[] = [
    { ...consent, spokenOptions: ["हाँ", "नहीं"] },
    { ...blank("Options"), kind: "multiple", options: ["A", "B"] },
  ];
  expect(
    collectAnswers(
      { fields, questions: fields.map((f) => f.text) },
      {
        survey_answers: JSON.stringify({ answer_1: "हाँ", answer_2: JSON.stringify(["A", "B"]) }),
      },
    ),
  ).toEqual(["Yes", "A, B"]);
});
