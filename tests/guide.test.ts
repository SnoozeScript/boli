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
import { blank, toDraft } from "../src/builder";
import { classifyAnswers } from "../src/server/turns-result";

const guide = await Bun.file(new URL("../src/web/public/docs/index.html", import.meta.url)).text();
const readme = await Bun.file(new URL("../README.md", import.meta.url)).text();

test("the setup guide and README point to reachable guide sections", () => {
  const ids = Array.from(guide.matchAll(/\bid="([^"]+)"/g), (match) => match[1]);
  expect(new Set(ids).size).toBe(ids.length);
  for (const section of ["voice", "settings", "check-agent", "connect", "calls"]) {
    expect(ids).toContain(section);
    expect(guide).toContain(`href="#${section}"`);
  }
  for (const [, target] of guide.matchAll(/href="#([^"]+)"/g)) expect(ids).toContain(target);
  for (const [, target] of readme.matchAll(/boli\.snoozescript\.dev\/docs\/#([\w-]+)/g))
    expect(ids).toContain(target);
});

test("the three documented Sarvam Chat examples produce the expected Boli responses", () => {
  const survey = toDraft({
    title: "Village water",
    language: "English",
    fields: [
      { ...blank("Is the hand pump working?", "pump"), kind: "yesno" },
      {
        ...blank("How many days has it been broken?", "days"),
        kind: "integer",
        rules: [{ source: "pump", op: "equals", value: "No" }],
      },
    ],
  });
  for (const [sample, expected] of [
    [{ answer_1: "Yes" }, ["Yes", null]],
    [{ answer_1: "No", answer_2: "3" }, ["No", "3"]],
    [{}, [null, null]],
  ] as const) {
    const survey_answers = JSON.stringify(sample);
    expect(guide).toContain(`<code>${survey_answers}</code>`);
    expect(readme).toContain(`\`${survey_answers}\``);
    expect(classifyAnswers(survey, { survey_answers }).answers).toEqual([...expected]);
  }
});
