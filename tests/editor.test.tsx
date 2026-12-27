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
import { renderToStaticMarkup } from "react-dom/server";
import { blank, formSchema, types } from "../src/builder";
import { Agent } from "../src/web/builder/Agent";
import { LogicEditor } from "../src/web/builder/Logic";
import { Panel } from "../src/web/builder/Panel";
import { FieldPicker, Question, withType } from "../src/web/builder/Question";
import { Translation, TranslationProgress } from "../src/web/builder/SurveyTools";
import { TranslatedSurvey } from "../src/web/builder/TranslatedSurvey";

test("the field picker offers every type and clears incompatible settings", () => {
  const html = renderToStaticMarkup(<FieldPicker insert={() => {}} disabled={false} />);
  for (const label of Object.values(types)) expect(html).toContain(label);
  const field = blank("How often?");
  const single = withType(field, "single");
  expect(single.options).toEqual(["", ""]);
  const multiple = withType({ ...single, options: ["Daily", "Weekly"] }, "multiple");
  expect(multiple.options).toEqual(["Daily", "Weekly"]);
  const rating = withType(multiple, "rating");
  expect(rating.options).toEqual([]);
  expect(rating.max).toBe(5);
  const text = withType(rating, "text");
  expect(text.max).toBeUndefined();
  expect(text.id).toBe(field.id);
  expect(
    formSchema.safeParse({ language: "English", title: "Access", fields: [text] }).success,
  ).toBe(true);
});

test("outline mode keeps question order controls and identifies conditional questions", () => {
  const first = blank("Where do you live?");
  const second = {
    ...blank("Which neighborhood?"),
    rules: [{ source: first.id, op: "equals" as const, value: "Kochi" }],
  };
  const html = renderToStaticMarkup(
    <Question
      fields={[first, second]}
      index={1}
      outline
      focus={() => {}}
      change={() => {}}
      move={() => {}}
      duplicate={() => {}}
      remove={() => {}}
    />,
  );
  expect(html).toContain("Move question 2 up");
  expect(html).toContain("Edit question 2");
  expect(html).toContain("Which neighborhood?");
  expect(html).toContain("Conditional");
  expect(html).not.toContain("<textarea");
});

test("closed docks keep the field picker inert and avoid starting an inspector", () => {
  const props = { open: false, narrow: false, width: 320, close() {}, resize() {} };
  const fields = renderToStaticMarkup(
    <Panel {...props} side="left" label="Fields">
      <FieldPicker insert={() => {}} disabled={false} />
    </Panel>,
  );
  expect(fields).toContain("inert");
  expect(fields).toContain("Find a field");
  const inspector = renderToStaticMarkup(
    <Panel {...props} side="right" label="Inspector">
      <button type="button">Start test</button>
    </Panel>,
  );
  expect(inspector).toContain("inert");
  expect(inspector).not.toContain("Start test");
});

test("the test inspector stays inline and explains what blocks an incomplete draft", () => {
  const html = renderToStaticMarkup(
    <Panel
      side="right"
      label="Inspector"
      narrow={false}
      width={324}
      close={() => {}}
      resize={() => {}}
    >
      <Agent
        form={{ title: "", language: "English", fields: [blank()] }}
        sarvam={false}
        reason="Enter a survey name."
        setRun={() => {}}
        onStep={() => {}}
      />
    </Panel>,
  );
  expect(html).toContain("Resize Inspector");
  expect(html).toContain("Start voice test");
  expect(html).toContain("Test with text");
  expect(html).toContain("disabled");
  expect(html).toContain("Enter a survey name.");
  expect(html).not.toContain("<dialog");
  expect(html).not.toContain("Use Sarvam speech");
});
test("a fallback link can be retargeted, but cannot accidentally gain a condition", () => {
  const f = { ...blank("Finished?"), routes: [{ to: "@end", match: "all" as const, rules: [] }] };
  const html = renderToStaticMarkup(<LogicEditor field={f} fields={[f]} set={() => {}} />);
  expect(html).toContain("Destination");
  expect(html).toContain("End survey");
  expect(html).toContain("Otherwise");
  expect(html).not.toContain("Add condition");
  expect(html).toContain("Add check");
});

test("translation is an explicit action and excludes original and saved languages", () => {
  const form = { language: "English" as const, title: "Test", fields: [blank("First?")] };
  const props = { form, close: () => {}, save: async () => {}, saveLabel: "Add languages" };
  const disabled = renderToStaticMarkup(<Translation {...props} enabled={false} />);
  expect(disabled).toContain("Set up AI models");
  expect(disabled).not.toContain('type="checkbox"');
  const ready = renderToStaticMarkup(<Translation {...props} enabled />);
  expect(ready).toContain("Translate survey");
  expect(ready).toContain("Translate to");
  expect(ready).toContain("Select all");
  expect(ready.match(/type="checkbox"/g)).toHaveLength(22);
  expect(ready).not.toContain("Change language only");
  expect(ready).toContain("Voice Agents");
  expect(ready).toContain("Translation and transcription");
  const saved = renderToStaticMarkup(
    <Translation {...props} enabled stored={[{ ...form, language: "Hindi" }]} />,
  );
  expect(saved).toContain("Saved · Hindi");
  expect(saved.match(/type="checkbox"/g)).toHaveLength(21);
});

test("translation meter shows term progress and reaches ten only for validated versions", () => {
  const meter = (completed: number, fraction: number, failed = 0) =>
    renderToStaticMarkup(
      <TranslationProgress
        active={completed + failed < 2 ? "Hindi" : undefined}
        total={2}
        completed={completed}
        fraction={fraction}
        failed={failed}
      />,
    );
  expect(meter(0, 0)).toContain('aria-valuenow="0"');
  expect(meter(0, 0.5)).toContain('aria-valuenow="2.5"');
  expect(meter(1, 0)).toContain("Translating into Hindi");
  expect(meter(1, 0, 1)).toContain("1 failed");
  expect(meter(1, 0, 1)).not.toContain("Completed");
  expect(meter(2, 0)).toContain("Completed");
  expect(meter(2, 0)).toContain('aria-valuenow="10"');
  expect(meter(2, 0).match(/width:100%/g)).toHaveLength(10);
});

test("review shows translated choices and flags unchanged text but accepts numeric ratings", () => {
  const choice = {
    ...blank("Which activity?", "activity"),
    kind: "single" as const,
    options: ["Presentation", "Group discussion"],
  };
  const rating = { ...blank("Rate it", "rating"), kind: "rating" as const, max: 5 };
  const source = { language: "English" as const, title: "Workshop", fields: [choice, rating] };
  const render = (label: string) =>
    renderToStaticMarkup(
      <TranslatedSurvey
        source={source}
        result={{
          language: "Hindi",
          title: "कार्यशाला",
          fields: [
            { ...choice, text: "कौन सी गतिविधि?", options: ["प्रस्तुति", label] },
            { ...rating, text: "अंक दें" },
          ],
        }}
      />,
    );
  const translated = render("समूह चर्चा");
  expect(translated).toContain("प्रस्तुति · समूह चर्चा");
  expect(translated).toContain("1 · 2 · 3 · 4 · 5");
  expect(translated).not.toContain("Check the translated choices.");
  expect(render("Group discussion")).toContain("Check the translated choices.");
});
