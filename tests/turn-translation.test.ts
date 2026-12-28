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
import { blank, type Form, toDraft } from "../src/builder";
import { languageDetails } from "../src/language";
import { database, migrate } from "../src/server/db";
import { sarvamModels } from "../src/server/sarvam-models";
import { savedQuestion, turnTranslation } from "../src/server/turn-translation";
import { createTurnSession, loadTurnResult, turnRoutes } from "../src/server/turns";
import { advance, initialTurn, type TurnDecision } from "../src/server/turns-engine";
import { turnResult } from "../src/server/turns-result";
import { callingLanguages, speechLocales } from "../src/shared";

const question: TurnDecision = {
  source_language: "English",
  language: "Hindi",
  revision: 3,
  slot: "answer_2",
  kind: "single",
  options: ["Bus", "Rail"],
  required: true,
  done: false,
  outcome: "ask",
  prompt: "Question 2. How do you travel? Bus, Rail",
};

test("switched calls use saved wording without losing original options or skipping consent", async () => {
  const survey = {
    id: "trip",
    title: "Travel",
    language: "English" as const,
    questions: ["Where?", "How do you travel?"],
    translations: [
      {
        language: "Hindi" as const,
        title: "यात्रा",
        fields: [
          blank("कहाँ?", "q1"),
          { ...blank("कैसे?", "q2"), kind: "single" as const, options: ["बस", "रेल"] },
        ],
      },
    ],
  };
  const render = turnTranslation(async (_, decision) => savedQuestion(survey, decision));
  expect(await render(survey.id, question)).toMatchObject({
    prompt: "2. कैसे? बस, रेल",
    prompt_language: "Hindi",
    options: ["Bus", "Rail"],
  });
  expect(
    savedQuestion(survey, { ...question, prompt: `Please confirm. ${question.prompt}` }),
  ).toBeUndefined();
});

test("turn translation shares prompt text within a survey and keeps the original choice labels", async () => {
  const sent: object[] = [];
  const api = sarvamModels(
    "test",
    async (url, init) => {
      expect(String(url)).toBe("https://api.sarvam.ai/translate");
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ translated_text: "सवाल २. आप कैसे सफर करते हैं? बस, रेल" });
    },
    { translate: "sarvam-translate:v1" },
  );
  const render = turnTranslation(async () => api);
  const [first, retry] = await Promise.all([render("s1", question), render("s1", question)]);
  expect(first).toEqual({
    ...question,
    prompt: "सवाल २. आप कैसे सफर करते हैं? बस, रेल",
    prompt_language: "Hindi",
  });
  expect(first).toEqual(retry);
  expect(sent).toEqual([
    {
      input: question.prompt,
      source_language_code: "en-IN",
      target_language_code: "hi-IN",
      model: "sarvam-translate:v1",
      mode: "formal",
    },
  ]);
  await render("s2", question);
  expect(sent).toHaveLength(2);
});

test("an unavailable translator or changed question number leaves the agent the original prompt and chosen language", async () => {
  let requests = 0;
  const render = turnTranslation(async () => ({
    async translatePrompt() {
      requests++;
      if (requests === 1) throw new Error("unavailable");
      return "सवाल ३. आप कैसे सफर करते हैं?";
    },
  }));
  expect(await render("s", question)).toEqual(question);
  expect(await render("s", question)).toEqual(question);
  for (const patch of [
    { language: "English" as const },
    { done: true },
    { prompt: "a".repeat(2001) },
  ]) {
    const decision = { ...question, ...patch };
    expect(await render("s", decision)).toBe(decision);
  }
  expect(await render(null, question)).toBe(question);
  expect(requests).toBe(2);
});

for (const language of callingLanguages) {
  const locale = speechLocales[language];
  test(`selecting ${locale} renders the next question and finishes in ${language}`, async () => {
    const source = language === "English" ? "Hindi" : "English";
    const form: Form = {
      language: source,
      title: "Transit",
      fields: [
        blank(source === "Hindi" ? "आप कहाँ जाते हैं?" : "Where do you go?", "destination"),
        { ...blank(source === "Hindi" ? "बस से?" : "By bus?", "bus"), kind: "yesno" },
      ],
    };
    const context = { boli_run_id: crypto.randomUUID(), interaction_id: "mock" };
    let state = initialTurn(form);
    function answer(slot: string, value: string, language?: string) {
      const next = advance(form, state, {
        ...context,
        action: "answer",
        slot,
        value,
        language,
        revision: state.revision,
      });
      state = next.state;
      return next.decision;
    }
    const [name, yes, no] = languageDetails[language];
    const translated = `2. ${name} — ${yes}, ${no}`;
    const sent: object[] = [];
    const api = sarvamModels("fixture", async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ translated_text: translated });
    });
    const render = turnTranslation(async () => api);
    answer("language", locale);
    answer("permission", languageDetails[source][1]);
    const next = answer("answer_1", "fixture destination", source);
    expect(await render("survey", next)).toMatchObject({
      language,
      prompt_language: language,
      prompt: translated,
      slot: "answer_2",
      options: ["Yes", "No"],
      revision: 3,
    });
    const end = answer("answer_2", no);
    expect(await render("survey", end)).toMatchObject({
      language,
      done: true,
      outcome: "complete",
      revision: 4,
    });
    expect(turnResult(form, state)).toMatchObject({
      language,
      answers: ["fixture destination", "No"],
      quality: "complete",
    });
    expect(JSON.stringify(sent)).not.toContain("fixture destination");
    expect(sent).toEqual([
      expect.objectContaining({
        input: next.prompt,
        source_language_code: speechLocales[source],
        target_language_code: language === "Odia" ? "od-IN" : locale,
        model: "mayura:v1",
      }),
    ]);
  });
}

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the call continues in the explicitly requested language without losing answers or sending them to translation",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      const runId = crypto.randomUUID();
      const id = crypto.randomUUID();
      await createTurnSession(db, {
        mode: "phone",
        runId,
        survey: {
          id,
          ...toDraft({
            title: "Transport",
            language: "English",
            fields: [
              blank("Why do you travel?", "why"),
              {
                ...blank("How do you travel?", "method"),
                kind: "single",
                options: ["Bus", "Rail"],
              },
              { ...blank("Do you have a pass?", "pass"), kind: "yesno" },
            ],
          }),
        },
      });
      const sent: string[] = [];
      const router = turnRoutes(db, "fixture", undefined, async (surveyId) => {
        expect(surveyId).toBe(id);
        return {
          async translatePrompt(prompt, from, to) {
            sent.push(prompt);
            expect(from).toBe("English");
            expect(to).toBe("Hindi");
            return prompt.startsWith("Question 2")
              ? "सवाल २. आप कैसे सफर करते हैं? बस, रेल"
              : "सवाल ३. क्या आपके पास पास है? हाँ, नहीं";
          },
        };
      });
      async function send(
        action: string,
        slot: string,
        revision: number,
        value: string,
        language?: string,
      ) {
        const res = await router.request("/sarvam/turn", {
          method: "POST",
          headers: { authorization: "Bearer fixture" },
          body: JSON.stringify({
            boli_run_id: runId,
            interaction_id: "mock",
            action,
            slot,
            revision,
            value,
            language,
          }),
        });
        expect(res.status).toBe(200);
        const { next_turn, ...decision } = (await res.json()) as TurnDecision & {
          next_turn: string;
        };
        expect(JSON.parse(next_turn)).toEqual(decision);
        return decision;
      }
      await send("language", "language", 0, "English");
      await send("answer", "permission", 1, "Yes");
      const reply = "मैं काम पर जाता हूँ";
      await send("language", "answer_1", 2, "Hindi");
      const next = await send("answer", "answer_1", 3, reply, "en-IN");
      expect(next).toMatchObject({
        language: "Hindi",
        slot: "answer_2",
        revision: 4,
        options: ["Bus", "Rail"],
        prompt: "सवाल २. आप कैसे सफर करते हैं? बस, रेल",
      });
      expect(await send("answer", "answer_1", 3, reply, "en-IN")).toEqual(next);
      expect(await send("answer", "answer_2", 4, "Bus")).toMatchObject({
        language: "Hindi",
        slot: "answer_3",
        prompt: "सवाल ३. क्या आपके पास पास है? हाँ, नहीं",
      });
      expect(await send("answer", "answer_3", 5, "हाँ")).toMatchObject({
        done: true,
        language: "Hindi",
      });
      expect(await loadTurnResult(db, runId)).toMatchObject({
        language: "Hindi",
        participation: "agreed",
        quality: "complete",
        answers: [reply, "Bus", "Yes"],
      });
      expect(sent).toHaveLength(3);
      expect(sent.join(" ")).not.toContain(reply);
    } finally {
      await db.$client.close();
    }
  },
);
