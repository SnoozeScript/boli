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
import { eq } from "drizzle-orm";
import { blank, type Field, type Form, formSchema, toDraft, walk } from "../src/builder";
import { database, migrate } from "../src/server/db";
import { collectAnswers } from "../src/server/sarvam";
import { turnEvents, turnSessions } from "../src/server/turn-schema";
import {
  classifyAnswers,
  createTurnSession,
  createTurnSessions,
  loadTurnResult,
  turnRoutes,
} from "../src/server/turns";
import {
  advance,
  initialTurn,
  pinForm,
  type TurnDecision,
  type TurnInput,
} from "../src/server/turns-engine";
import { turnResult } from "../src/server/turns-result";
import { binary, canonicalAnswer } from "../src/server/turns-values";

const consent: Field = {
  ...blank("Can we continue?", "consent"),
  kind: "yesno",
  participation: true,
};
const bus: Field = { ...blank("Did you take a bus?", "bus"), kind: "yesno", required: true };
const wait: Field = {
  ...blank("Minutes waited?", "wait"),
  kind: "integer",
  min: 0,
  required: true,
  rules: [{ source: bus.id, op: "equals", value: "Yes" }],
};
const rating: Field = { ...blank("Rate the service", "rating"), kind: "rating", max: 5 };
const form: Form = { title: "Transit", language: "English", fields: [consent, bus, wait, rating] };
const survey = { ...toDraft(form), id: crypto.randomUUID() };
const context = { boli_run_id: crypto.randomUUID(), interaction_id: "session-A" };

function interview(f = form) {
  let state = initialTurn(f);
  function send(
    action: TurnInput["action"],
    slot?: string,
    value?: string,
    revision = state.revision,
    language?: string,
  ) {
    const next = advance(f, state, { ...context, action, slot, value, revision, language });
    state = next.state;
    return next.decision;
  }
  return {
    send,
    result: (extraction?: Record<string, unknown>) => turnResult(f, state, extraction),
    state: () => state,
  };
}

test("participation binds only to a chosen, unconditional Q1 and cannot have a default", () => {
  const unmarked = { ...consent, participation: undefined };
  const legacy = { ...survey, fields: [unmarked, bus, wait, rating] };
  expect(pinForm(legacy).fields[0]?.participation).toBeUndefined();
  expect(pinForm(legacy, consent.id).fields[0]?.participation).toBe(true);
  expect(classifyAnswers(legacy, { answer_1: "Yes" }, consent.id).quality).toBe("consent_only");
  expect(classifyAnswers(legacy, { answer_2: "Yes" }, consent.id).quality).toBe("review");
  expect(classifyAnswers(legacy, { answer_1: "Yes" }, bus.id).quality).toBe("review");
  expect(legacy.fields[0]?.participation).toBeUndefined();
  const mapped = { questions: survey.questions, fields: form.fields };
  expect(collectAnswers(mapped, { answer_1: "Yes" })).toEqual([null, null, null, null]);
  expect(collectAnswers(mapped, { answer_2: "No", answer_4: "3" })).toEqual([
    null,
    null,
    null,
    null,
  ]);
  expect(collectAnswers(mapped, { answer_1: "हाँ", answer_2: "नहीं", answer_4: "३" })).toEqual([
    null,
    "No",
    null,
    "3",
  ]);
  expect(() => pinForm(legacy, bus.id)).toThrow();
  for (const fields of [
    [bus, consent],
    [{ ...consent, defaultValue: "Yes" }],
    [{ ...consent, kind: "text" }],
  ]) {
    expect(formSchema.safeParse({ ...form, fields }).success).toBe(false);
  }
  expect(walk(form.fields, new Map([[consent.id, "No"]])).current).toBeUndefined();
});

test("a separate participation gate protects unmarked surveys and never consumes Q1", () => {
  const run = interview({ ...form, fields: [bus] });
  expect(run.send("start").slot).toBe("language");
  expect(run.send("answer", "language", "hello").revision).toBe(0);
  expect(run.send("language", "language", "Hindi")).toMatchObject({
    slot: "permission",
    revision: 1,
  });
  expect(run.send("answer", "answer_1", "Yes").outcome).toBe("stale");
  for (const reply of ["Hello", "yes or no", "maybe", "Hindi", "I can hear you", ""])
    expect(run.send("answer", "permission", reply)).toMatchObject({
      outcome: "clarify",
      revision: 1,
    });
  expect(run.send("skip", "permission").outcome).toBe("clarify");
  expect(run.send("answer", "permission", "हाँ").slot).toBe("answer_1");
  expect(run.result().quality).toBe("consent_only");
  expect(run.send("answer", "answer_1", "No").done).toBe(true);
  expect(run.result()).toMatchObject({
    quality: "complete",
    answers: ["No"],
    participation: "agreed",
  });
});

test("the opening language choice never agrees to participate in any supported calling language", () => {
  for (const [language, yes, no] of [
    ["English", "Yes", "No"],
    ["Hindi", "हाँ", "नहीं"],
    ["Tamil", "ஆம்", "இல்லை"],
    ["Telugu", "అవును", "కాదు"],
    ["Bengali", "হ্যাঁ", "না"],
    ["Marathi", "हो", "नाही"],
    ["Gujarati", "હા", "ના"],
    ["Kannada", "ಹೌದು", "ಇಲ್ಲ"],
    ["Malayalam", "അതെ", "ഇല്ല"],
    ["Punjabi", "ਹਾਂ", "ਨਹੀਂ"],
    ["Odia", "ହଁ", "ନା"],
  ] as const) {
    const run = interview();
    expect(run.send("answer", "answer_1", yes).revision).toBe(0);
    expect(run.send("language", "language", language)).toMatchObject({
      language,
      slot: "answer_1",
    });
    expect(run.result().participation).toBe("pending");
    expect(run.send("answer", "answer_1", yes).slot).toBe("answer_2");
    expect(run.send("answer", "answer_2", no).slot).toBe("answer_4");
    expect(run.result()).toMatchObject({ language, answers: [null, "No", null, null] });
  }
});

test("the opening language preference takes priority over detection and stays separate from consent", () => {
  const run = interview();
  expect(run.send("start").prompt).toContain("most comfortable");
  expect(run.send("language", "language", "Assamese").outcome).toBe("clarify");
  expect(run.send("language", "language", "Hindi", 0, "en-IN").language).toBe("Hindi");
  expect(run.result().participation).toBe("pending");
});

test("saved Kannada calls use Kannada for permission, retries, numbering and closing", () => {
  const run = interview({
    language: "Kannada",
    title: "ಸಾರಿಗೆ",
    fields: [{ ...blank("ನೀವು ಬಸ್ಸಿನಲ್ಲಿ ಹೋಗುತ್ತೀರಾ?", "bus"), kind: "yesno" }],
  });
  const turns = [
    run.send("language", "language", "Kannada"),
    run.send("answer", "permission", "maybe", 1, "English"),
    run.send("answer", "permission", "yes", 1, "English"),
    run.send("answer", "answer_1", "maybe", 2, "English"),
    run.send("answer", "answer_1", "no", 2, "English"),
  ];
  for (const turn of turns) {
    expect(turn.language).toBe("Kannada");
    expect(turn.prompt).toMatch(/\p{Script=Kannada}/u);
    expect(turn.prompt).not.toMatch(/[a-z]/i);
  }
  expect(turns.at(-1)?.done).toBe(true);
});

test("Kannada stays selected through English consent, retry, answers and closing", () => {
  const run = interview();
  run.send("language", "language", "ಕನ್ನಡ", 0, "en-IN");
  const next = run.send("answer", "answer_1", "Yes", 1, "en-IN");
  expect(next).toMatchObject({ revision: 2, language: "Kannada", slot: "answer_2" });
  expect(next.prompt).toContain("ಹೌದು, ಇಲ್ಲ");
  expect(run.send("answer", "answer_2", "maybe", 2, "English")).toMatchObject({
    revision: 2,
    language: "Kannada",
    outcome: "clarify",
    slot: "answer_2",
  });
  expect(run.send("answer", "answer_2", "Yes", 2, "English").language).toBe("Kannada");
  expect(run.send("answer", "answer_3", "౨", 3, "te-IN").language).toBe("Kannada");
  expect(run.send("answer", "answer_4", "5", 4, "en-IN")).toMatchObject({
    revision: 5,
    language: "Kannada",
    done: true,
  });
  expect(run.result()).toMatchObject({ language: "Kannada", answers: [null, "Yes", "2", "5"] });
  expect(run.send("language", undefined, "Tamil")).toMatchObject({
    revision: 5,
    language: "Kannada",
    done: true,
  });
  expect(run.send("correct", "answer_4", "invalid", 5, "Tamil")).toMatchObject({
    revision: 5,
    language: "Kannada",
    outcome: "complete",
    done: true,
  });
});

test("only explicit language changes repeat the pending question without giving consent", () => {
  const run = interview({ ...form, fields: [bus] });
  run.send("language", "language", "English");
  expect(run.send("language", "permission", "Tamil")).toMatchObject({
    revision: 2,
    language: "Tamil",
    slot: "permission",
  });
  expect(run.send("answer", "permission", "Yes", 1, "Hindi").outcome).toBe("stale");
  expect(run.send("answer", "answer_1", "Yes", 2, "Hindi").outcome).toBe("stale");
  expect(run.send("answer", "permission", undefined, 2, "Tamil").revision).toBe(2);
  expect(run.state()).toMatchObject({ language: "Tamil", participation: "pending", entries: [] });
  expect(run.send("answer", "permission", "हाँ", 2, "hi")).toMatchObject({
    revision: 3,
    language: "Tamil",
    slot: "answer_1",
  });
  expect(run.send("language", "answer_1", "Telugu")).toMatchObject({
    revision: 4,
    language: "Telugu",
    slot: "answer_1",
  });
  expect(run.send("repeat")).toMatchObject({ revision: 4, language: "Telugu" });
  expect(run.state().entries).toEqual([]);
  run.send("answer", "answer_1", "No");
  expect(run.result()).toMatchObject({ language: "Telugu", answers: ["No"] });
});

test("decline and withdrawal still win over language changes", () => {
  const run = interview();
  run.send("language", "language", "Hindi");
  expect(run.send("answer", "answer_1", "இல்லை", 1, "Tamil")).toMatchObject({
    outcome: "declined",
    revision: 2,
    language: "Hindi",
    done: true,
  });
  expect(run.send("answer", "answer_1", "Yes", 2, "English")).toMatchObject({
    outcome: "declined",
    revision: 2,
    language: "Hindi",
    done: true,
  });
  const withdrawal = interview();
  withdrawal.send("language", "language", "English");
  withdrawal.send("answer", "answer_1", "Yes", 1, "hi-IN");
  withdrawal.send("answer", "answer_2", "No", 2, "Tamil");
  withdrawal.send("withdraw", "answer_1", undefined, 0, "Telugu");
  expect(withdrawal.send("answer", "answer_4", "5", 4, "English")).toMatchObject({
    language: "English",
    revision: 4,
    outcome: "withdrawn",
    done: true,
  });
  expect(withdrawal.state().entries).toEqual([]);
});

test("sustained speech in a distinct script preserves the answer and chosen language", () => {
  const tamil = "நான் தினமும் பேருந்தில் வேலைக்கு செல்கிறேன்";
  const telugu = "నేను ప్రతిరోజూ బస్సులో పనికి వెళ్తాను";
  const fields = [consent, ...["first", "second", "third"].map((id) => blank("Comment?", id))];
  const run = interview({ ...form, fields });
  run.send("language", "language", "English");
  run.send("answer", "answer_1", "Yes");
  expect(run.send("answer", "answer_2", tamil)).toMatchObject({
    revision: 3,
    language: "English",
    slot: "answer_3",
  });
  expect(run.send("answer", "answer_3", telugu, 3, "unsupported")).toMatchObject({
    revision: 4,
    language: "English",
    slot: "answer_4",
  });
  expect(run.send("answer", "answer_4", tamil, 4, "hi-IN").language).toBe("English");
  expect(run.result().answers).toEqual([null, tamil, telugu, tamil]);
});

test("short replies, names, code switches, shared scripts and choice labels cannot infer language", () => {
  const option = "நான் தினமும் பேருந்தில் வேலைக்கு செல்கிறேன்";
  const fields: Field[] = [
    consent,
    blank("Comment?", "comment"),
    { ...blank("Pick one", "choice"), kind: "single", options: [option, "Other"] },
  ];
  for (const value of [
    "தமிழ்",
    "சரவணன் முத்துக்குமார்",
    "௧௨ ௩௪ ௫௬ ௭௮",
    "நான் தினமும் bus வேலைக்கு செல்கிறேன்",
    "मैं हर सुबह बस से आता हूँ",
    "আমি প্রতিদিন বাসে করে কাজে যাই",
    "I travel to work every day",
  ]) {
    const run = interview({ ...form, fields });
    run.send("language", "language", "Gujarati");
    run.send("answer", "answer_1", "ஆம்");
    expect(run.send("answer", "answer_2", value).language).toBe("Gujarati");
    expect(run.send("answer", "answer_3", option).language).toBe("Gujarati");
    expect(run.result().answers).toEqual([null, value, option]);
  }
});

test("a language switch, correction and zero preserve original slots and clear ineligible replies", () => {
  const run = interview();
  expect(run.send("language", "language", "हिन्दी")).toMatchObject({
    revision: 1,
    slot: "answer_1",
  });
  expect(run.send("answer", "answer_1", "हाँ")).toMatchObject({ revision: 2, slot: "answer_2" });
  expect(run.send("answer", "answer_1", "Yes", 1).outcome).toBe("stale");
  expect(run.send("skip", "answer_2").outcome).toBe("clarify");
  expect(run.send("language", "answer_2", "ta-IN")).toMatchObject({
    language: "Tamil",
    slot: "answer_2",
  });
  expect(run.send("answer", "answer_2", "இல்லை.").slot).toBe("answer_4");
  expect(run.result()).toMatchObject({ quality: "partial", answers: [null, "No", null, null] });
  expect(run.send("answer", "answer_4", "9").outcome).toBe("clarify");
  expect(run.send("answer", "answer_4", "४").done).toBe(true);
  expect(run.send("correct", "answer_2", "Yes").slot).toBe("answer_3");
  expect(run.send("answer", "answer_3", "०").done).toBe(true);
  expect(run.result()).toMatchObject({ quality: "complete", answers: [null, "Yes", "0", "4"] });
  expect(run.send("correct", "answer_2", "No").done).toBe(true);
  expect(new Map(run.state().entries).has("wait")).toBe(false);
  expect(run.result()).toMatchObject({ quality: "complete", answers: [null, "No", null, "4"] });
  expect(
    run.result({ survey_answers: '{"answer_1":"Yes","answer_2":"No","answer_4":"4"}' }).quality,
  ).toBe("complete");
  for (const survey_answers of [
    "{}",
    "bad",
    '{"answer_2":"No","answer_3":"4"}',
    '{"answer_2":"No","answer_4":"1"}',
  ])
    expect(run.result({ survey_answers })).toMatchObject({
      quality: "review",
      answers: [null, null, null, null],
    });
});

test("ambiguity, consent-only, empty and withdrawal never yield a response", () => {
  const run = interview();
  expect(run.result({ survey_answers: "{}" }).quality).toBe("empty");
  expect(run.result({ survey_answers: '{"answer_2":"Yes"}' }).quality).toBe("review");
  run.send("language", "language", "English");
  run.send("answer", "answer_1", "Yes");
  expect(run.result()).toMatchObject({
    quality: "consent_only",
    answers: [null, null, null, null],
  });
  run.send("answer", "answer_2", "No");
  expect(run.send("withdraw", "answer_2", undefined, 0)).toMatchObject({
    done: true,
    outcome: "withdrawn",
  });
  expect(run.state().entries).toHaveLength(0);
  expect(run.send("answer", "answer_4", "4").outcome).toBe("withdrawn");
  expect(run.send("opt_out").done).toBe(true);
  expect(run.result({ survey_answers: '{"answer_1":"Yes","answer_2":"No"}' })).toMatchObject({
    quality: "withdrawn",
    answers: [null, null, null, null],
    optOut: true,
  });
  for (const no of ["No, I do not consent.", "नहीं", "নহয়", "இல்லை"]) {
    const decline = interview();
    decline.send("language", "language", "Hindi");
    expect(decline.send("answer", "answer_1", no)).toMatchObject({
      done: true,
      outcome: "declined",
    });
    expect(decline.result().quality).toBe("declined");
  }
});

test("notes, constants and calculations do not create answers or renumber calls", () => {
  const run = interview({
    ...form,
    fields: [
      consent,
      { ...blank("Intro", "note"), kind: "note" },
      { ...blank("Internal", "constant"), kind: "hidden", defaultValue: "unused" },
      {
        ...blank("Total", "total"),
        kind: "calculate",
        calculation: { fn: "count", sources: ["constant"] },
      },
      { ...blank("Comment", "comment"), defaultValue: "placeholder" },
    ],
  });
  run.send("language", "language", "English");
  const prompt = run.send("answer", "answer_1", "Yes");
  expect(prompt.slot).toBe("answer_5");
  expect(prompt.prompt).toContain("Intro");
  expect(prompt.prompt).not.toContain("unused");
  expect(run.send("skip", "answer_5").done).toBe(true);
  expect(run.result()).toMatchObject({
    quality: "consent_only",
    answers: [null, null, null, null, null],
  });
});

test("duration extractions preserve the requested unit, branch and integer constraints", () => {
  const pump: Field = { ...blank("Is the hand pump working?", "pump"), kind: "yesno" };
  const days: Field = {
    ...blank("How many days has it been broken?", "days"),
    kind: "integer",
    min: 0,
    max: 365,
    rules: [{ source: pump.id, op: "equals", value: "No" }],
  };
  const result = (answers: Record<string, string>, field = days) =>
    classifyAnswers(
      toDraft({ title: "Village water", language: "English", fields: [pump, field] }),
      { survey_answers: JSON.stringify(answers) },
    );
  for (const answer_2 of ["3", "3 days", "३ days", "3 DAYS"]) {
    expect(result({ answer_1: "No", answer_2 })).toMatchObject({
      quality: "complete",
      answers: ["No", "3"],
    });
  }
  expect(result({ answer_1: "Yes" })).toMatchObject({
    quality: "complete",
    answers: ["Yes", null],
  });
  expect(result({})).toMatchObject({ quality: "empty", answers: [null, null] });
  expect(result({ answer_1: "Yes", answer_2: "3 days" }).quality).toBe("review");
  for (const answer_2 of [
    "3 weeks",
    "3-4 days",
    "about 3 days",
    "3.5 days",
    "-1 day",
    "366 days",
  ]) {
    expect(result({ answer_1: "No", answer_2 }).quality).toBe("review");
  }
  for (const text of ["How many pumps?", "How many days or hours?", "How many weeks?"]) {
    expect(result({ answer_1: "No", answer_2: "3 days" }, { ...days, text }).quality).toBe(
      "review",
    );
  }
});

test("legacy callback validation gates required permission and detects branch conflicts", () => {
  const quality = (answers: Record<string, unknown>) =>
    classifyAnswers(survey, { survey_answers: JSON.stringify(answers) });
  expect(quality({}).quality).toBe("empty");
  for (const answers of [
    { answer_2: "Yes", answer_3: "0" },
    { answer_1: "maybe", answer_2: "Yes" },
    { answer_1: "Yes", answer_4: "5" },
    { answer_1: "Yes", answer_2: "No", answer_3: "1" },
  ])
    expect(quality(answers)).toMatchObject({
      quality: "review",
      answers: [null, null, null, null],
    });
  expect(quality({ answer_1: "No" }).quality).toBe("declined");
  expect(quality({ answer_1: "Yes" }).quality).toBe("consent_only");
  expect(quality({ answer_1: "Yes", answer_2: "Yes", answer_3: "०" }).quality).toBe("partial");
  expect(quality({ answer_1: "Yes", answer_2: "No", answer_4: "4" })).toMatchObject({
    quality: "complete",
    answers: [null, "No", null, "4"],
  });
  const legacy = { title: "Transit", language: "Hindi" as const, questions: ["Comments?"] };
  expect(classifyAnswers(legacy, { answer_1: "नहीं" })).toMatchObject({
    quality: "complete",
    answers: ["नहीं"],
  });
  expect(binary("yes/no")).toBeUndefined();
  expect(canonicalAnswer({ ...blank(), kind: "score" }, '["३","५"]')).toEqual(["3", "5"]);
});

test("the HTTP tool requires a configured bearer, a run and a real interaction binding", async () => {
  const db = {} as ReturnType<typeof database>;
  const url = "/sarvam/turn";
  const secret = "local-test";
  const router = turnRoutes(db, secret);
  const headers = { Authorization: `Bearer ${secret}` };
  expect((await turnRoutes(db).request(url, { method: "POST", headers })).status).toBe(404);
  expect((await router.request(url, { method: "POST" })).status).toBe(401);
  expect(
    (await router.request(url, { method: "POST", headers: { Authorization: "Bearer wrong" } }))
      .status,
  ).toBe(401);
  for (const payload of [
    { ...context, action: "start", interaction_id: "" },
    { ...context, action: "answer", phone: "+15550100000" },
    { ...context, action: "answer", revision: "NaN" },
    { ...context, action: "start", boli_run_id: "missing" },
  ])
    expect(
      (await router.request(url, { method: "POST", headers, body: JSON.stringify(payload) }))
        .status,
    ).toBe(400);
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "tool serializes simultaneous submissions and erases state on withdrawal",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      const runId = crypto.randomUUID();
      const practice = crypto.randomUUID();
      const expired = crypto.randomUUID();
      const ids = [runId, crypto.randomUUID()];
      await createTurnSessions(db, { runIds: ids, mode: "phone", survey });
      await createTurnSession(db, { runId: practice, mode: "practice", survey });
      await createTurnSession(db, {
        runId: expired,
        mode: "phone",
        survey,
        expiresAt: new Date(0),
      });
      const stops: string[] = [];
      const router = turnRoutes(db, "local-test", async (_tx, id, optOut, outcome) => {
        stops.push([id, optOut, outcome].join(":"));
      });
      const post = (extra: object) =>
        router.request("/sarvam/turn", {
          method: "POST",
          headers: { Authorization: "Bearer local-test" },
          body: JSON.stringify({
            ...context,
            boli_run_id: runId,
            action: "language",
            revision: "0",
            language: "Hindi",
            slot: "language",
            ...extra,
          }),
        });
      const turn = async (extra: object) => {
        const response = await post(extra);
        expect(response.status).toBe(200);
        const { next_turn, ...decision } = (await response.json()) as TurnDecision & {
          next_turn: string;
        };
        expect(JSON.parse(next_turn)).toEqual(decision);
        return decision;
      };
      expect((await post({ boli_run_id: expired })).status).toBe(404);
      const start = await turn({});
      expect(start.slot).toBe("answer_1");
      expect((await post({ interaction_id: "session-B" })).status).toBe(404);
      const confirm = {
        action: "answer",
        slot: "answer_1",
        revision: "1",
        value: "Yes",
        language: "ta-IN",
      };
      const [first, again] = await Promise.all([turn(confirm), turn(confirm)]);
      expect(first).toEqual(again);
      expect(first).toMatchObject({ revision: 2, language: "Hindi", slot: "answer_2" });
      expect((await turn({ ...confirm, value: "No" })).outcome).toBe("stale");
      const unclear = {
        action: "answer",
        slot: "answer_2",
        revision: "2",
        value: "maybe",
        language: "Telugu",
      };
      const retry = await turn(unclear);
      expect(retry).toMatchObject({
        revision: 2,
        language: "Hindi",
        slot: "answer_2",
        outcome: "clarify",
      });
      expect(await turn(unclear)).toEqual(retry);
      await turn({
        action: "answer",
        slot: "answer_2",
        revision: "2",
        value: "No",
        language: undefined,
      });
      expect(await loadTurnResult(db, runId, undefined, "session-B")).toBeUndefined();
      expect(await loadTurnResult(db, runId, undefined, "session-A")).toMatchObject({
        quality: "partial",
        language: "Hindi",
        answers: [null, "No", null, null],
      });
      expect(await loadTurnResult(db, practice)).toBeUndefined();
      await turn({ action: "opt_out" });
      await turn({ action: "opt_out" });
      expect((await turn(confirm)).outcome).toBe("withdrawn");
      expect(stops).toEqual([`${runId}:true:withdrawn`]);
      const [row] = await db.select().from(turnSessions).where(eq(turnSessions.runId, runId));
      expect(row?.state.entries).toEqual([]);
      expect(await db.select().from(turnEvents).where(eq(turnEvents.runId, runId))).toEqual([]);
      expect(
        await loadTurnResult(db, runId, { survey_answers: '{"answer_1":"Yes","answer_2":"Yes"}' }),
      ).toMatchObject({
        quality: "withdrawn",
        answers: [null, null, null, null],
      });
    } finally {
      await db.$client.close();
    }
  },
);

test("structured campaign answers keep all four English and Marathi slots and reject malformed maps", () => {
  const form = toDraft({
    title: "Agriculture",
    language: "English",
    fields: ["Name", "Family", "Income", "Crops"].map((q, i) => blank(q, `field${i}`)),
  });
  for (const answers of [
    ["Example", "4", "50000", "Rice"],
    ["नमुना", "४", "५००००", "तांदूळ"],
  ]) {
    const survey_answers = Object.fromEntries(
      answers.map((answer, i) => [`answer_${i + 1}`, answer]),
    );
    expect(classifyAnswers(form, { survey_answers })).toMatchObject({
      quality: "complete",
      answers,
    });
  }
  for (const invalid of [
    { answer_5: "extra" },
    { answer_2: 42 },
    { answer_2: "a".repeat(2001) },
    { extra: "unknown" },
  ]) {
    expect(
      collectAnswers(
        { ...form, fields: form.fields ?? null },
        { survey_answers: { answer_1: "Example", ...invalid } },
      ),
    ).toEqual([null, null, null, null]);
  }
});
