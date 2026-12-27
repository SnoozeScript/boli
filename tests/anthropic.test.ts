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
import { Hono } from "hono";
import { proposalRequest } from "../src/assistant";
import { chatTarget } from "../src/assistant-history";
import { formSchema } from "../src/builder";
import { type Directory, modelSettings } from "../src/model-tasks";
import { compatibleAssistant } from "../src/server/assistant";
import { assistantTurn } from "../src/server/assistant-actions";
import { threadRequest } from "../src/server/assistant-threads";
import { type Database, database, migrate } from "../src/server/db";
import { modelConfig } from "../src/server/model-config";
import { canonicalUrl, type ModelNetwork, modelTransport } from "../src/server/model-endpoint";
import { user } from "../src/server/schema";
import { turnInput } from "../src/voice-survey";

const baseUrl = "https://messages.example.com/proxy/v1";
const connection = { provider: "anthropic", baseUrl, model: "claude-sonnet-4-6" } as const;
const apiKey = "test-key-only";
const signal = new AbortController().signal;

function message(text: string, tool?: { name: string; input: unknown }) {
  return Response.json({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: connection.model,
    content: tool ? [{ type: "tool_use", id: "tool_1", ...tool }] : [{ type: "text", text }],
    stop_reason: tool ? "tool_use" : "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 6, output_tokens: 5 },
  });
}

test("Anthropic discovery and test use provider-specific paths and headers through the pinned transport", async () => {
  expect(canonicalUrl("https://api.anthropic.com/", "anthropic")).toBe(
    "https://api.anthropic.com/v1",
  );
  expect(canonicalUrl(`${baseUrl}/messages/`, "anthropic")).toBe(baseUrl);
  const requests: string[] = [];
  const network: ModelNetwork = {
    resolve: async () => ["8.8.8.8"],
    send: async (url, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("host")).toBe("messages.example.com");
      expect(headers.get("x-api-key")).toBe(apiKey);
      expect(headers.get("anthropic-version")).toBe("2023-06-01");
      expect(headers.has("authorization")).toBeFalse();
      expect(headers.has("api-subscription-key")).toBeFalse();
      expect(init?.redirect).toBe("error");
      requests.push(String(url));
      if (String(url).endsWith("/models"))
        return Response.json({
          data: [{ id: connection.model, type: "model" }, { id: "other-id" }, { id: apiKey }],
          has_more: false,
        });
      expect(JSON.parse(String(init?.body))).toMatchObject({
        model: connection.model,
        messages: [{ role: "user" }],
      });
      return message("OK");
    },
  };
  const app = new Hono<{ Variables: { userId: string } }>();
  app.use("*", async (c, next) => {
    c.set("userId", "tester");
    await next();
  });
  app.route("/models", modelConfig({} as Database, crypto.randomUUID(), undefined, network).routes);
  const post = (action: string, key?: string) =>
    app.request(`/models/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...connection, baseUrl: `${baseUrl}/messages`, apiKey: key }),
    });
  expect((await post("discover")).status).toBe(400);
  expect(await (await post("discover", apiKey)).json()).toEqual({
    models: [connection.model, "other-id"],
  });
  expect(await (await post("test", apiKey)).json()).toEqual({ ok: true });
  await expect(
    modelTransport(baseUrl, network, "anthropic")(`${baseUrl}/chat/completions`),
  ).rejects.toThrow("Invalid endpoint");
  await expect(modelTransport(baseUrl, network, "custom")(`${baseUrl}/messages`)).rejects.toThrow(
    "Invalid endpoint",
  );
  expect(requests).toEqual([
    "https://8.8.8.8/proxy/v1/models",
    "https://8.8.8.8/proxy/v1/messages",
  ]);
});

test("Anthropic assistant targets support conversation history and local tool calls", async () => {
  const profile = {
    ...connection,
    id: crypto.randomUUID(),
    active: true,
    speech: false,
    name: "Claude",
  };
  const target = chatTarget({ available: true, speechDefault: false, models: [profile] }, "auto");
  expect(threadRequest.parse({ id: crypto.randomUUID(), version: 0, target }).target.provider).toBe(
    "anthropic",
  );
  const messages = [{ role: "user" as const, content: "Create a survey" }];
  const current = { title: "", language: "English" as const, fields: [] };
  const turn = assistantTurn({} as Database, "tester", { mode: "auto", current, messages }, true);
  const clarification = { question: "Which topic?", choices: ["Travel", "Water"] };
  const client = compatibleAssistant(connection, apiKey, async (url, init) => {
    expect(String(url)).toBe(`${baseUrl}/messages`);
    const body = JSON.parse(String(init?.body));
    expect(body.system[0].text).toContain("Boli");
    expect(body.tools.some((item: { name: string }) => item.name === "askUser")).toBeTrue();
    return message("", { name: "askUser", input: clarification });
  });
  expect(await client.chat(messages, signal, turn)).toBe(clarification.question);
  expect(turn.clarification).toEqual(clarification);
});

test("Anthropic drafting, practice and insights request structured responses", async () => {
  const form = {
    title: "Travel",
    language: "English",
    fields: [{ id: "q1", text: "Do you walk?", kind: "yesno" }],
  };
  const turn = { action: "answer" as const, answer: "Yes", reply: "Thanks." };
  const report = { summary: "One response", answers: [["Yes"]], findings: [] };
  const replies = [form, turn, report];
  const client = compatibleAssistant(connection, apiKey, async (_, init) => {
    const body = JSON.parse(String(init?.body));
    const input = replies.shift();
    if (body.output_config?.format?.type === "json_schema") return message(JSON.stringify(input));
    expect(body.tools[0].name).toBe("json");
    return message("", { name: "json", input });
  });
  const draft = proposalRequest.parse({
    prompt: "Create a travel survey",
    current: { title: "", language: "English", fields: [] },
  });
  expect(await client.propose(draft, signal)).toMatchObject(form);
  expect(
    await client.turn(
      turnInput.parse({ language: "English", question: form.fields[0], transcript: "Yes" }),
      signal,
    ),
  ).toEqual(turn);
  expect(await client.report(formSchema.parse(form), [["Yes"]], signal)).toEqual(report);
  expect(replies).toHaveLength(0);
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "an Anthropic connection reopens with its saved default, without sharing credentials across protocols",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const uid = crypto.randomUUID();
    const secret = crypto.randomUUID();
    const activeModel = "catalog-id";
    const network: ModelNetwork = {
      resolve: async () => ["8.8.8.8"],
      send: async (url, init) => {
        expect(String(url)).toBe("https://8.8.8.8/proxy/v1/messages");
        expect(new Headers(init?.headers).get("x-api-key")).toBe(apiKey);
        expect(JSON.parse(String(init?.body)).model).toBe(activeModel);
        return message("Ready");
      },
    };
    try {
      await migrate(db);
      await db.insert(user).values({ id: uid, email: `${uid}@example.com`, name: "test" });
      const app = new Hono<{ Variables: { userId: string } }>();
      app.use("*", async (c, next) => {
        c.set("userId", uid);
        await next();
      });
      app.route("/models", modelConfig(db, secret, undefined, network).routes);
      const post = (path: string, data: object) =>
        app.request(`/models${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
      const result = await post("", { ...connection, name: "Claude", apiKey });
      const directory = (await result.json()) as Directory;
      expect(JSON.stringify(directory)).not.toContain(apiKey);
      expect(directory.models).toMatchObject([{ ...connection, active: true, speech: false }]);
      const prefs = { ...modelSettings(directory.models), activeModel };
      expect((await post("/settings", prefs)).status).toBe(200);
      const reopened = modelConfig(db, secret, undefined, network);
      expect(modelSettings((await reopened.directory(uid)).models)).toEqual(prefs);
      const id = prefs.active;
      if (!id) throw new Error("Missing active connection");
      expect((await post("/test", { ...connection, provider: "custom", id })).status).toBe(400);
      expect((await post("/settings", { ...prefs, speech: id })).status).toBe(404);
      expect(
        await reopened.chat(
          uid,
          id,
          [{ role: "user", content: "Hello" }],
          signal,
          false,
          undefined,
          activeModel,
        ),
      ).toBe("Ready");
    } finally {
      await db.delete(user).where(eq(user.id, uid));
      await db.$client.close();
    }
  },
);
