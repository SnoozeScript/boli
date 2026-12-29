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
import { blank, type Form } from "../src/builder";
import { callGreetings, callOverrides } from "../src/call-languages";
import type { Auth } from "../src/server/auth";
import { database, migrate } from "../src/server/db";
import { user } from "../src/server/schema";
import { surveys } from "../src/server/surveys";
import { callingLanguages, type Survey, surveyLanguages, surveyVersion } from "../src/shared";
import { requestedSurveyLanguage, scriptMismatches, translationOnly } from "../src/survey-language";
import { readTranslation } from "../src/web/builder/TranslatedSurvey";

const english: Form = {
  title: "Travel",
  language: "English",
  fields: [{ ...blank("How?", "q1"), kind: "single", options: ["Bus", "Train"] }],
};
const hindi: Form = {
  title: "यात्रा",
  language: "Hindi",
  fields: [{ ...blank("कैसे?", "q1"), kind: "single", options: ["बस", "रेल"] }],
};

test("translation errors survive streams, broken gateways and interrupted responses", async () => {
  const headers = { "Content-Type": "application/x-ndjson" };
  for (const response of [
    new Response("<html>Gateway error</html>", { status: 504 }),
    new Response(""),
    new Response('{"progress":0.25}\n', { headers }),
    new Response('{"result":{"error":"Could not translate this version."}}\n', { headers }),
  ]) {
    await expect(readTranslation(response, english, "Hindi")).rejects.toThrow(
      "Could not translate this version.",
    );
  }
  await expect(
    readTranslation(new Response(null, { status: 429 }), english, "Hindi"),
  ).rejects.toThrow("Translation limit");
  await expect(
    readTranslation(
      Response.json({ error: "Wait 15 seconds before trying again." }, { status: 429 }),
      english,
      "Hindi",
    ),
  ).rejects.toThrow("Wait 15 seconds");
  expect(await readTranslation(Response.json(hindi), english, "Hindi")).toEqual(hindi);
});

test("all eleven call languages have a greeting, and unsupported calls are blocked", () => {
  expect(Object.keys(callGreetings).sort()).toEqual([...callingLanguages].sort());
  for (const language of callingLanguages) {
    const overrides = callOverrides(language);
    expect(overrides.initial_language_name).toBe(language);
    expect(overrides.initial_bot_message).toEndWith("?");
  }
  expect(() => callOverrides("Assamese")).toThrow();
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "languages persist together across reload, concurrent additions, practice and calling",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      const owner = crypto.randomUUID();
      await db.insert(user).values({ id: owner, name: "Test", email: `${owner}@example.test` });
      let uid: string = owner;
      const auth = { api: { getSession: async () => ({ user: { id: uid } }) } } as unknown as Auth;
      const origin = "http://localhost:5173";
      const dialed: Survey[] = [];
      const api = surveys(
        db,
        auth,
        origin,
        async (survey) => {
          dialed.push(survey);
          return crypto.randomUUID();
        },
        owner,
      );
      const post = (path: string, body: unknown) =>
        api.request(`/workspace/surveys${path}`, {
          method: "POST",
          headers: { origin, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      const created = await post("", { ...english, translations: [hindi] });
      expect(created.status).toBe(201);
      const survey = (await created.json()) as Survey;
      expect(surveyLanguages(survey)).toEqual(["English", "Hindi"]);
      const add = (version: Form) =>
        post(`/${survey.id}/translations`, { translations: [version] });
      const tamil: Form = { ...english, language: "Tamil" };
      uid = crypto.randomUUID();
      expect((await add(tamil)).status).toBe(404);
      uid = owner;
      expect((await add(english)).status).toBe(400);
      expect((await add({ ...tamil, fields: [blank("Different?", "q2")] })).status).toBe(400);
      expect((await add({ ...hindi, title: "Different" })).status).toBe(409);
      expect((await add(hindi)).status).toBe(200);
      const responses = await Promise.all([add(tamil), add({ ...english, language: "Assamese" })]);
      expect(responses.map((r) => r.status)).toEqual([200, 200]);
      const data = (await (await api.request("/workspace/data")).json()) as { surveys: Survey[] };
      expect(data.surveys).toHaveLength(1);
      const saved = data.surveys[0];
      if (!saved) throw new Error("Survey missing");
      expect(saved.id).toBe(survey.id);
      expect(surveyLanguages(saved).sort()).toEqual(["Assamese", "English", "Hindi", "Tamil"]);
      expect(surveyVersion(saved, "English")?.questions).toEqual(["How?"]);
      expect(surveyVersion(saved, "Hindi")?.questions).toEqual(["कैसे?"]);
      expect(surveyVersion(saved, "Marathi")).toBeUndefined();
      const runId = crypto.randomUUID();
      const practice = await post(`/${saved.id}/test-responses`, {
        id: runId,
        language: "Hindi",
        answers: ["बस"],
      });
      expect(practice.status).toBe(201);
      const history = await (await api.request("/workspace/responses?mode=practice")).json();
      expect(history).toMatchObject({
        total: 1,
        items: [{ surveyId: saved.id, surveyLanguage: "Hindi", answers: ["बस"] }],
      });
      const run = (id: string) => api.request(`/workspace/responses?mode=practice&testRun=${id}`);
      expect(await (await run(runId)).json()).toEqual(history);
      expect(await (await run(crypto.randomUUID())).json()).toMatchObject({ total: 0, items: [] });
      expect((await run("invalid")).status).toBe(400);
      const call = (language: string) =>
        post(`/${saved.id}/calls`, {
          id: crypto.randomUUID(),
          mode: "phone",
          phone: "+12025550123",
          language,
          consent: true,
        });
      expect((await call("Assamese")).status).toBe(400);
      expect((await call("Marathi")).status).toBe(400);
      expect((await call("Hindi")).status).toBe(202);
      expect(dialed).toMatchObject([{ id: saved.id, language: "Hindi", questions: ["कैसे?"] }]);
    } finally {
      await db.$client.close();
    }
  },
);

test("a Telugu preview cannot silently accept Kannada wording", async () => {
  const version = {
    ...english,
    language: "Telugu",
    fields: [{ ...english.fields[0], text: "ನಿಮ್ಮ ಹೆಸರೇನು?", options: ["PG", "UG"] }],
  };
  await expect(readTranslation(Response.json(version), english, "Telugu")).rejects.toThrow(
    "validated",
  );
  version.fields = [{ ...english.fields[0], text: "మీ విద్యార్హత ఏమిటి?", options: ["PG", "UG"] }];
  expect((await readTranslation(Response.json(version), english, "Telugu")).fields[0]?.id).toBe(
    "q1",
  );
});

test("translation commands stay distinct from additions and mentions", () => {
  expect(requestedSurveyLanguage("Do it in telgu")).toBe("Telugu");
  expect(requestedSurveyLanguage("Translate to తెలుగు")).toBe("Telugu");
  expect(requestedSurveyLanguage("తెలుగులో ప్రశ్నలు అడగండి")).toBe("Telugu");
  expect(requestedSurveyLanguage("Ask if they speak Telugu")).toBeUndefined();
  expect(requestedSurveyLanguage("Ask in Telugu or in Kannada")).toBeUndefined();
  expect(translationOnly("Translate this survey to Telugu")).toBe(true);
  expect(translationOnly("Add 3 questions in Telugu")).toBe(false);
});

test("flag legacy mixed wording without blocking edits to another question", () => {
  const mixed = { ...english, fields: [...english.fields, blank("ನಿಮ್ಮ ಹೆಸರೇನು?", "q2")] };
  expect(scriptMismatches(mixed)).toEqual([2]);
  expect(
    scriptMismatches({ ...mixed, fields: [...mixed.fields, blank("Where?", "q3")] }, mixed),
  ).toEqual([]);
});
