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
import { blank } from "../src/builder";
import { assistant } from "../src/server/assistant";
import type { Auth } from "../src/server/auth";
import type { Database } from "../src/server/db";
import type { sarvamModels } from "../src/server/sarvam-models";
import { surveys } from "../src/server/surveys";
import { type Language, languages, type Survey } from "../src/shared";
import { readTranslation } from "../src/web/builder/TranslatedSurvey";

const form = { title: "Travel", language: "English" as const, fields: [blank("Where?", "q1")] };
const targets = languages.filter((language) => language !== form.language);

function workspace(translate: ReturnType<typeof sarvamModels>["translate"]) {
  const origin = "http://localhost:5173";
  const auth = {
    api: { getSession: async () => ({ user: { id: "owner" } }) },
  } as unknown as Auth;
  const db = {
    select: () => ({ from: () => ({ where: async () => [] }) }),
    insert: () => ({ values: (row: object) => ({ returning: async () => [row] }) }),
  } as unknown as Database;
  const ai = assistant({ SARVAM_MODELS_API_KEY: "fixture", BOLI_AI_USER_IDS: "owner" }, async () =>
    Response.json({ audios: ["SUQz"] }),
  );
  if (!ai?.speech) throw new Error("Missing mock speech client");
  ai.speech.translate = translate;
  const api = surveys(db, auth, origin, undefined, undefined, ai);
  const post = (route: string, body: unknown, stream = false) =>
    api.request(`/workspace/${route}`, {
      method: "POST",
      headers: {
        origin,
        "Content-Type": "application/json",
        ...(stream && { "X-Boli-Stream": "activity" }),
      },
      body: JSON.stringify(body),
    });
  return { post, translate: (target: string) => post("demo/translate", { form, target }) };
}

test("translation of every target, four retries and a single multilingual save fit after voice previews", async () => {
  const failed = targets.slice(0, 4);
  const pending = new Set<Language>(failed);
  const { post, translate } = workspace(async (input, language) => {
    if (pending.delete(language)) throw new Error("temporary failure");
    return { ...input, language };
  });
  const preview = () => post("demo/speak", { language: "English", text: "Preview" });
  for (let i = 0; i < 30; i++) expect((await preview()).status).toBe(200);
  expect((await preview()).status).toBe(429);
  const copies = [];
  for (const target of [...targets, ...failed]) {
    const retry = pending.has(target);
    const response = await translate(target);
    expect(response.status).toBe(retry ? 502 : 200);
    if (!retry) copies.push(await response.json());
  }
  const response = await post("surveys", { ...form, translations: copies });
  expect(response.status).toBe(201);
  const saved = (await response.json()) as Survey;
  expect(saved.language).toBe("English");
  expect(saved.translations?.map((v) => v.language).sort()).toEqual([...targets].sort());
});

test("unsuccessful translations release the target immediately but still consume the minute budget", async () => {
  const { translate } = workspace(async () => {
    throw new Error("unavailable");
  });
  for (let i = 0; i < targets.length + 4; i++) expect((await translate("Hindi")).status).toBe(502);
  expect((await translate("Tamil")).status).toBe(429);
});

test("duplicate targets are blocked both during a translation and after it succeeds", async () => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const { translate } = workspace(async (input, language) => {
    started.resolve();
    await finish.promise;
    return { ...input, language };
  });
  const first = translate("Hindi");
  await started.promise;
  expect((await translate("Hindi")).status).toBe(429);
  finish.resolve();
  expect((await first).status).toBe(200);
  expect((await translate("Hindi")).status).toBe(429);
});

test("the translation stream delivers real progress before a validated result", async () => {
  const finish = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const { post } = workspace(async (input, language, _signal, progress) => {
    progress?.(0.5);
    await finish.promise;
    return { ...input, language, fields: [blank("कहाँ?", "q1")] };
  });
  const response = await post("demo/translate", { form, target: "Hindi" }, true);
  expect(response.headers.get("Content-Type")).toContain("application/x-ndjson");
  const pending = readTranslation(response, form, "Hindi", (fraction) => {
    expect(fraction).toBe(0.5);
    started.resolve();
  });
  await started.promise;
  finish.resolve();
  expect((await pending).language).toBe("Hindi");
});
