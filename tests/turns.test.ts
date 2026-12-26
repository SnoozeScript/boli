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
  ) {
    const next = advance(f, state, { ...context, action, slot, value, revision });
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
    ["Assamese", "হয়", "নহয়"],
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
      const confirm = { action: "answer", slot: "answer_1", revision: "1", value: "Yes" };
      const [first, again] = await Promise.all([turn(confirm), turn(confirm)]);
      expect(first).toEqual(again);
      expect(first.revision).toBe(2);
      expect((await turn({ ...confirm, value: "No" })).outcome).toBe("stale");
      await turn({ action: "answer", slot: "answer_2", revision: "2", value: "No" });
      expect(await loadTurnResult(db, runId, undefined, "session-B")).toBeUndefined();
      expect(await loadTurnResult(db, runId, undefined, "session-A")).toMatchObject({
        quality: "partial",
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
