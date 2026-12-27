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
import { eq, inArray } from "drizzle-orm";
import { chatTarget, type Exchange, thinkingLevels } from "../src/assistant-history";
import { blank, type Form } from "../src/builder";
import { assistant, tokenBase, tokenModel } from "../src/server/assistant";
import { modelHistory, proposalHistory, resumeThread } from "../src/server/assistant-threads";
import type { Auth } from "../src/server/auth";
import { database, migrate } from "../src/server/db";
import { surveysTable, user } from "../src/server/schema";
import { surveys } from "../src/server/surveys";

const current: Form = {
  language: "English",
  title: "Water",
  fields: [{ ...blank("Is water available?", "q1"), kind: "yesno" }],
};
const target = {
  profile: null,
  provider: "sarvam",
  model: tokenModel,
  endpoint: tokenBase,
} as const;
const turn: Exchange = {
  location: { page: "Builder", title: "Water" },
  prompt: "Review water",
  content: "OK",
};

test("history replays complete pairs within budget and keeps sensitive contexts separate", () => {
  const turns: Exchange[] = [
    turn,
    { ...turn, prompt: "private", restricted: "answers" },
    { ...turn, prompt: "attachment", restricted: "document" },
    {
      ...turn,
      prompt: "another question",
      draft: {
        ...current,
        fields: [
          ...current.fields,
          { ...blank("Private", "h"), kind: "hidden", defaultValue: "secret-sentinel" },
        ],
      },
    },
  ];
  const regular = modelHistory(turns);
  expect(regular.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  expect(regular[0]?.content).toContain("Review water");
  expect(regular[2]?.content).toContain("another question");
  expect(regular[3]?.content).toContain("Is water available?");
  expect(regular[3]?.content).not.toContain("secret-sentinel");
  expect(
    modelHistory(turns, "document")
      .map((m) => m.content)
      .join(" "),
  ).toContain("attachment");
  expect(modelHistory(turns, "document")).toHaveLength(2);
  expect(modelHistory(turns, "answers")).toHaveLength(6);
  expect(modelHistory(turns, undefined, 30)).toEqual([]);
});

test("proposed edits preserve previous wording even when the current copy has the same title", () => {
  const source: Form = {
    ...current,
    fields: [
      blank("Call old@example.com about water?", "q1"),
      { ...blank("Internal", "h"), kind: "hidden", defaultValue: "secret-sentinel" },
    ],
  };
  const { draft: _, ...memory } = proposalHistory(current, source);
  expect(memory.wordingChanges).toEqual([
    { question: 1, before: "Call [redacted] about water?", after: "Is water available?" },
  ]);
  const latest = modelHistory([{ ...turn, ...memory }])[1]?.content;
  expect(latest).toContain("Call [redacted] about water?");
  expect(latest).not.toContain("old@example.com");
  expect(latest).not.toContain("secret-sentinel");
});

test("only supported thinking levels are offered for each model", () => {
  expect(thinkingLevels(target)).toEqual(["none", "low", "high", "max"]);
  expect(thinkingLevels({ ...target, model: "sarvam-105b-conversations" })).toEqual([]);
  expect(thinkingLevels({ ...target, model: "unknown" })).toEqual([]);
  expect(thinkingLevels({ ...target, provider: "custom", model: "gpt-5.1" })).toContain("medium");
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "account chat survives model effort changes, page and survey switches, and concurrent updates",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const uid = crypto.randomUUID(),
      other = crypto.randomUUID();
    const water = crypto.randomUUID(),
      roads = crypto.randomUUID();
    const origin = "http://localhost:5173";
    const auth = {
      api: {
        getSession: async ({ headers }: { headers: Headers }) => ({
          user: { id: headers.get("user") },
        }),
      },
    } as unknown as Auth;
    const calls: { messages: { role: string; content: string }[]; reasoning_effort: string }[] = [];
    const ai = assistant(
      { SARVAM_MODELS_API_KEY: "test", BOLI_AI_USER_IDS: [uid, other].join(",") },
      async (_, init) => {
        const body = JSON.parse(String(init?.body));
        calls.push(body);
        const content = body.response_format ? JSON.stringify(current) : `Review ${calls.length}`;
        return Response.json({
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
        });
      },
    );
    const api = surveys(db, auth, origin, undefined, undefined, ai);
    function request(path: string, body?: object, owner = uid, method = body ? "POST" : "GET") {
      return api.request(`/workspace/${path}`, {
        method,
        headers: { origin, user: owner, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
    }
    try {
      await migrate(db);
      await db
        .insert(user)
        .values([uid, other].map((id) => ({ id, name: "QA", email: `${id}@example.com` })));
      await db.insert(surveysTable).values(
        [
          { id: water, title: "Water" },
          { id: roads, title: "Roads" },
        ].map((s) => ({
          ...s,
          ownerId: uid,
          language: "English" as const,
          questions: ["Available?"],
        })),
      );
      const directory = await (await request("models")).json();
      expect(chatTarget(directory, "auto")).toEqual(target);
      const id = crypto.randomUUID();
      const thread = { id, version: 0, target, effort: "high" };
      const first = {
        thread,
        current,
        page: "Builder",
        view: {
          page: "Builder",
          surveyId: water,
          layout: "questions",
          inspector: "logic",
          selectedQuestionId: "q1",
        },
        messages: [{ role: "user", content: "Review this question" }],
      };
      const reply = await (await request("assist/chat", first)).json();
      expect(reply).toEqual({ content: "Review 1", thread: { id, version: 1 } });
      expect(calls[0]?.reasoning_effort).toBe("high");
      expect((await request("assist/chat", first)).status).toBe(409);
      const ref = { ...thread, version: 1, effort: "low" as const };
      const next = {
        thread: ref,
        current: { ...current, title: "", fields: [] },
        page: "Responses",
        view: { page: "Responses", surveyId: roads, mode: "practice", pageNumber: 1 },
        messages: [
          { role: "user", content: "Fabricated" },
          { role: "assistant", content: "Fabricated reply" },
          { role: "user", content: "And here?" },
        ],
      };
      expect((await request("assist/chat", next, other)).status).toBe(409);
      expect(
        (await request("assist/chat", { ...next, thread: { ...ref, effort: "medium" } })).status,
      ).toBe(409);
      expect(
        (
          await request("assist/chat", {
            ...next,
            thread: { ...ref, target: { ...target, model: "changed" } },
          })
        ).status,
      ).toBe(409);
      expect(calls).toHaveLength(1);
      expect((await request("assist/chat", next)).status).toBe(200);
      expect(calls[1]?.reasoning_effort).toBe("low");
      const messages = calls[1]?.messages ?? [];
      expect(messages[1]?.content).toContain("Previous view");
      expect(messages[1]?.content).toContain(water);
      expect(messages[2]?.content).toBe("Review 1");
      expect(messages.at(-1)?.content).toContain("Current Boli view");
      expect(messages.at(-1)?.content).toContain(roads);
      expect(messages.at(-1)?.content).not.toContain(water);
      expect(JSON.stringify(messages)).not.toContain("Fabricated");

      const path = `threads/${id}`;
      const list = await request("threads");
      expect(list.headers.get("cache-control")).toContain("no-store");
      const page = await list.json();
      expect(page.items).toHaveLength(1);
      expect(page.items[0].turns).toBeUndefined();
      expect(page.items[0].title).toBe("Review this question");
      expect((await (await request("threads", undefined, other)).json()).items).toEqual([]);
      expect((await request(path, undefined, other)).status).toBe(404);
      await request(path, undefined, other, "DELETE");
      const saved = await (await request(path)).json();
      expect(saved.turns[0].location).toMatchObject({
        surveyId: water,
        page: "Builder",
        question: 1,
      });
      expect(saved.turns[1]).toMatchObject({
        prompt: "And here?",
        effort: "low",
        location: { title: "Roads", surveyId: roads, page: "Responses", source: "practice" },
      });
      const draft = await request("assist", {
        thread: { ...ref, version: 2, effort: "max" },
        page: "Builder",
        current: { ...current, fields: [], title: "" },
        prompt: "Draft a survey",
      });
      expect((await draft.json()).thread).toEqual({ id, version: 3 });
      expect(calls[2]?.reasoning_effort).toBe("max");
      expect(calls[2]?.messages.at(-1)?.content).toContain("Review 1");
      expect((await (await request(path)).json()).turns[2].draft.title).toBe("Water");
      const resume = (version: number) =>
        resumeThread(db, uid, { ...ref, version, since: 2 }, "auto", target, null);
      const a = await resume(3),
        b = await resume(3);
      expect(a?.history).toHaveLength(6);
      expect(a?.history[0]?.content).toContain("Review this question");
      expect(await a?.save(turn.location, turn)).toEqual({ id, version: 4 });
      expect(await b?.save(turn.location, turn)).toBeUndefined();
      const slow = await resume(4);
      expect(slow).toBeDefined();
      await request(path, undefined, uid, "DELETE");
      expect(await slow?.save(turn.location, turn)).toBeUndefined();
      expect((await request(path)).status).toBe(404);
    } finally {
      await db.delete(surveysTable).where(eq(surveysTable.ownerId, uid));
      await db.delete(user).where(inArray(user.id, [uid, other]));
      await db.$client.close();
    }
  },
);
