import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { blank, type Field, type Form } from "../src/builder";
import { Agent, Transcript } from "../src/web/builder/Agent";
import { type Exchange, interpret, progress } from "../src/web/builder/conversation";
import { speechBoundary } from "../src/web/builder/voice";

const permission: Field = {
  ...blank("Did you get water?", "water"),
  kind: "yesno",
  required: true,
  routes: [{ to: "@end", match: "all", rules: [{ source: "water", op: "equals", value: "No" }] }],
};
const hours: Field = {
  ...blank("How many hours?", "hours"),
  kind: "integer",
  max: 24,
  requiredIf: { match: "all", rules: [{ source: "water", op: "equals", value: "Yes" }] },
};
const form: Form = { language: "English", title: "Water", fields: [permission, hours] };

test("a correction recalculates the branch and clears the prior route's answers", () => {
  const yes = interpret(form, permission, new Map(), "Yes please.");
  const next = progress(form.fields, [yes]);
  expect(next.current?.id).toBe("hours");
  expect(next.current?.required).toBe(true);
  expect(interpret(form, hours, next.answers, "skip").answer).toBeUndefined();
  const quantity = interpret(form, hours, next.answers, "four");
  expect(progress(form.fields, [yes, quantity]).provided.get("hours")).toBe("4");
  const corrected = progress(form.fields, [interpret(form, permission, new Map(), "No.")]);
  expect(corrected.current).toBeUndefined();
  expect([...corrected.provided]).toEqual([["water", "No"]]);
});

test("Sarvam clarifications, invalid replies and required skips leave the same question open", () => {
  const answers = new Map([["water", "Yes"]]);
  const unclear = interpret(form, hours, answers, "not sure", {
    action: "clarify",
    answer: null,
    reply: "Approximately how long?",
  });
  expect(unclear.reply).toBe("Approximately how long?");
  expect(unclear.answer).toBeUndefined();
  expect(
    interpret(form, hours, answers, "all week", { action: "answer", answer: "48", reply: "Thanks" })
      .answer,
  ).toBeUndefined();
  expect(
    interpret(form, hours, answers, "pass", { action: "skip", answer: null, reply: "Okay" }).answer,
  ).toBeUndefined();
  expect(
    interpret(form, hours, answers, "again", { action: "repeat", answer: null, reply: "Again" })
      .reply,
  ).toContain(hours.text);
  expect(
    interpret(form, hours, answers, "about two hours", {
      action: "answer",
      answer: "2",
      reply: "Thanks",
    }).answer,
  ).toBe("2");
});

test("literal speech supports translated choices, Indic numbers, optional skips, ranking and grid order", () => {
  expect(interpret({ ...form, language: "Hindi" }, permission, new Map(), "हाँ।").answer).toBe(
    "Yes",
  );
  expect(interpret(form, hours, new Map(), "१८").answer).toBe("18");
  expect(interpret(form, hours, new Map(), "skip").answer).toBe("");
  const ranked: Field = { ...blank("Rank sources"), kind: "rank", options: ["Tap", "Well"] };
  expect(interpret(form, ranked, new Map(), "well, tap.").answer).toEqual(["Well", "Tap"]);
  expect(interpret(form, ranked, new Map(), "well").answer).toBeUndefined();
  const grid: Field = { ...blank("Rate service"), kind: "score", rows: ["Speed", "Quality"] };
  expect(interpret(form, grid, new Map(), "four and five").answer).toEqual(["4", "5"]);
});

test("the microphone boundary ignores initial silence, isolated clicks and short pauses", () => {
  const done = speechBoundary();
  expect(done(0, 1200)).toBe(false);
  expect(done(0.2, 1500)).toBe(false);
  expect(done(0, 3500)).toBe(false);
  expect(done(0.12, 3600)).toBe(false);
  expect(done(0.14, 3690)).toBe(false);
  expect(done(0, 4600)).toBe(false);
  expect(done(0.12, 4800)).toBe(false);
  expect(done(0, 5900)).toBe(false);
  expect(done(0, 6000)).toBe(true);
});

test("the transcript contains both speakers, normalized replies never replace what was said", () => {
  const history: Exchange[] = [
    { key: "clarify", id: "water", text: "Sorry?", reply: "Could you say yes or no?" },
    { key: "confirmed", id: "water", text: "Yes I did", answer: "Yes", reply: "Thank you." },
  ];
  const html = renderToStaticMarkup(<Transcript form={form} history={history} current={hours} />);
  expect(html).toContain("Conversation");
  expect(html).toContain("Yes I did");
  expect(html).toContain("Could you say yes or no?");
  expect(html).toContain("How many hours?");
  expect(html.match(/Did you get water/g)).toHaveLength(1);
  expect(html).not.toContain("<input");
  expect(html).not.toContain("<button");
  const intro = renderToStaticMarkup(
    <Agent form={form} sarvam setRun={() => {}} onStep={() => {}} />,
  );
  expect(intro).toContain("Start voice test");
  expect(intro).toContain("Test with text");
  expect(intro).toContain("microphone");
  expect(intro).toContain("Charges may apply");
});
