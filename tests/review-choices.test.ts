// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { blank, type Field, toDraft } from "../src/builder";
import { classifyAnswers } from "../src/server/turns-result";
import { reviewDraft, unmatchedChoice } from "../src/web/review-choices";

const fields: Field[] = [
  {
    ...blank("उपयोगिता", "use"),
    kind: "single",
    options: ["बहुत उपयोगी", "कुछ उपयोगी", "बिल्कुल उपयोगी नहीं है"],
  },
  { ...blank("संभावना", "likely"), kind: "single", options: ["संभावित", "असंभाव्य"] },
  blank("अन्य", "other"),
];
const survey = { id: "test", ...toDraft({ title: "Review", language: "Hindi", fields }) };

test("mixed-language suggestions remain editable valid survey choices and preserve free text", () => {
  const raw = ["somewhat useful", "Likely", "Likely"];
  const draft = reviewDraft(survey, fields, raw, "English");
  expect(draft).toEqual(["कुछ उपयोगी", "संभावित", "Likely"]);
  expect(raw[0]).toBe("somewhat useful");
  expect(
    classifyAnswers(survey, { answer_1: draft[0], answer_2: draft[1], answer_3: draft[2] }).quality,
  ).toBe("complete");
  let message = "";
  expect(
    classifyAnswers(survey, { answer_1: "other" }, null, (m) => {
      message = m;
    }).quality,
  ).toBe("review");
  expect(message).toContain("Q1");
});
test("saved translations match by stable field and position, unknown labels stay flagged", () => {
  const english = {
    title: "English",
    language: "English" as const,
    fields: fields.map((f) =>
      f.id === "use" ? { ...f, options: ["Excellent", "Fair", "Poor"] } : f,
    ),
  };
  const draft = reviewDraft(
    { ...survey, translations: [english] },
    fields,
    ["FAIR", "not likely at all", null],
    "English",
  );
  expect(draft).toEqual(["कुछ उपयोगी", "not likely at all", null]);
  expect(fields[1] && unmatchedChoice(fields[1], draft[1])).toBe(true);
});
