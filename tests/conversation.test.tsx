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
import { blank, type Field, type Form } from "../src/builder";
import { languages } from "../src/shared";
import { Agent, type Rehearsal, Transcript, VoiceMark } from "../src/web/builder/Agent";
import { agentPrompt, type Exchange, interpret, progress } from "../src/web/builder/conversation";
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

test("negative consent takes the end route even when the model skips, misreads or fails", () => {
  const consent = { ...permission, text: "May I record your answers?" };
  const survey = { ...form, fields: [consent, hours] };
  for (const text of ["No", "No, I do not consent.", "I don’t consent.", "No, thank you."]) {
    for (const turn of [
      { action: "skip", answer: null, reply: "OK" },
      { action: "clarify", answer: null, reply: "Please answer." },
      { action: "answer", answer: "Yes", reply: "OK" },
      { action: "answer", answer: null, reply: "OK" },
      undefined,
    ] as const) {
      const exchange = interpret(survey, consent, new Map(), text, turn);
      expect(exchange).toMatchObject({ answer: "No", reply: "", text });
      const route = progress(survey.fields, [exchange]);
      expect(route.current).toBeUndefined();
      expect([...route.provided]).toEqual([["water", "No"]]);
    }
  }
});

test("explicit binary options outrank model actions without inferring ambiguous consent", () => {
  const skip = { action: "skip", answer: null, reply: "OK" } as const;
  const hindi: Form = { ...form, language: "Hindi" };
  const custom: Field = { ...permission, spokenOptions: ["मैं सहमत हूँ", "मैं सहमत नहीं हूँ"] };
  for (const [field, text, answer] of [
    [permission, "Yes.", "Yes"],
    [permission, "हाँ।", "Yes"],
    [permission, "नहीं।", "No"],
    [custom, "मैं सहमत हूँ।", "Yes"],
    [custom, "मैं सहमत नहीं हूँ।", "No"],
  ] as const) {
    expect(interpret(hindi, field, new Map(), text, skip).answer).toBe(answer);
  }
  expect(interpret(form, permission, new Map(), "இல்லை.", skip, "Tamil").answer).toBe("No");
  expect(interpret(form, permission, new Map(), "skip", skip).answer).toBeUndefined();
  expect(
    interpret(form, permission, new Map(), "Yes or no?", {
      action: "clarify",
      answer: null,
      reply: "May I continue?",
    }).answer,
  ).toBeUndefined();
  expect(interpret(form, hours, new Map(), "No", skip).answer).toBe("");
});

test("valid answers and skips advance without speaking the caller's words back", () => {
  const question = {
    ...permission,
    text: "Did you take a bus last week?",
    required: false,
    routes: [],
  };
  const followup = blank("How do you usually travel?", "travel");
  const survey = { ...form, fields: [question, followup] };
  const text = "I did not take a bus last week.";
  const accepted = interpret(survey, question, new Map(), text, {
    action: "answer",
    answer: "No",
    reply: text,
  });
  expect(accepted).toMatchObject({ answer: "No", reply: "" });
  expect(agentPrompt(survey.language, followup, accepted)).toBe(followup.text);
  const html = renderToStaticMarkup(
    <Transcript form={survey} history={[accepted]} current={followup} />,
  );
  expect(html.split(text)).toHaveLength(2);
  expect(html).toContain(followup.text);
  const skip = interpret(survey, question, new Map(), "Pass", {
    action: "skip",
    answer: null,
    reply: "I prefer to skip.",
  });
  expect(skip).toMatchObject({ answer: "", reply: "" });
  expect(agentPrompt(survey.language, followup, skip)).toBe(followup.text);
});

test("completion uses the survey language even on an early exit or a different detected language", () => {
  const survey: Form = { ...form, language: "Hindi" };
  const answer = interpret(
    survey,
    permission,
    new Map(),
    "No.",
    {
      action: "answer",
      answer: "No",
      reply: "No, I did not.",
    },
    "English",
  );
  const { current } = progress(survey.fields, [answer]);
  expect(current).toBeUndefined();
  expect(agentPrompt(survey.language, current, answer)).toBe("धन्यवाद।");
  const html = renderToStaticMarkup(<Transcript form={survey} history={[answer]} />);
  expect(html).toContain("धन्यवाद।");
  expect(html).not.toContain("No, I did not.");
  for (const language of languages) expect(agentPrompt(language, undefined, answer)).toBeTruthy();
});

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
  expect(agentPrompt(form.language, hours, unclear)).toBe("Approximately how long?");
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

test("the waveform reflects microphone levels, mute and completion independently", () => {
  const quiet = renderToStaticMarkup(<VoiceMark phase="listening" level={0} />);
  const loud = renderToStaticMarkup(<VoiceMark phase="listening" level={3} />);
  expect(quiet).toContain("--voice-volume:0.54");
  expect(loud).toContain("--voice-volume:1.5");
  expect(quiet.match(/<line /g)).toHaveLength(11);
  expect(renderToStaticMarkup(<VoiceMark phase="muted" />)).toContain('data-phase="muted"');
  expect(renderToStaticMarkup(<VoiceMark phase="complete" />)).not.toContain("<line ");
});

test("the inspector shows the real route, preserves a resumed transcript and offers a saved result", () => {
  function render(run?: Rehearsal) {
    return renderToStaticMarkup(
      <Agent
        form={form}
        sarvam
        run={run}
        setRun={() => {}}
        onStep={() => {}}
        saveTest={async () => {}}
      />,
    );
  }
  expect(render()).toContain('role="switch"');
  expect(render()).toContain("Microphone");
  const active: Rehearsal = {
    id: "test",
    startedAt: Date.now(),
    result: "idle",
    cloud: false,
    history: [{ id: "water", text: "Yes", answer: "Yes", reply: "Thanks." }],
  };
  const html = render(active);
  expect(html).toContain("End test");
  expect(html).toContain("Previous question");
  expect(html).toContain("Reply to the agent");
  expect(html).toContain("How many hours?");
  expect(html).not.toContain("Thanks.");
  expect(html).not.toContain("Save test response");
  const complete = {
    ...active,
    history: [{ id: "water", text: "No", answer: "No", reply: "Thank you." }],
  };
  expect(render(complete)).toContain("1 answered · 1 skipped");
  expect(render(complete)).toContain("Save test response");
  expect(render(complete)).not.toContain("Reply to the agent");
  expect(render({ ...complete, result: "saved" })).toContain("View saved test runs");
});
