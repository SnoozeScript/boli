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
import { Hono } from "hono";
import { proposalRequest } from "../src/assistant";
import { type Directory, modelSettings } from "../src/model-tasks";
import { assistant, tokenBase, tokenModel } from "../src/server/assistant";
import { assistantTurn } from "../src/server/assistant-actions";
import { type Database, database, migrate } from "../src/server/db";
import { demoRoutes } from "../src/server/demo";
import { modelConfig } from "../src/server/model-config";
import {
  canonicalUrl,
  type ModelNetwork,
  modelTransport,
  resolvePublic,
} from "../src/server/model-endpoint";
import { modelProfiles, user } from "../src/server/schema";

const baseUrl = "https://chat.example.com/v1";
const model = "company/frontier-1";
const incoming = { name: "Testing", provider: "custom", baseUrl, model };
const key = "secret-for-tests";
const signal = new AbortController().signal;
const messages = [{ role: "user" as const, content: "Help me start" }];
function reply(content: string) {
  return Response.json({
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 3, completion_tokens: 6, total_tokens: 9 },
  });
}
test("Sarvam discovery classifies the public catalog by endpoint and only uses credentials when provided", async () => {
  const headers: string[] = [];
  const network: ModelNetwork = {
    resolve: async () => [],
    send: async (url, init) => {
      expect(String(url)).toBe(`${tokenBase}/models`);
      headers.push(new Headers(init?.headers).get("api-subscription-key") ?? "public");
      return Response.json({
        object: "list",
        data: [
          {
            id: "glm5.3",
            type: "chat",
            endpoints: ["/v2/chat/completions", "/v2/responses"],
            access: "standard",
          },
          {
            id: "deepseekv4-pro",
            type: "chat",
            endpoints: ["/v2/chat/completions"],
            access: "provisioned",
            status: "beta",
          },
          { id: "clef", type: "decision", endpoints: ["/v2/systemone"] },
          { id: "sarvam-prism", type: "decision" },
          { id: "embeddinggemma-2", type: "embedding", endpoints: ["/v2/embeddings"] },
          { id: "disabled", active: false },
          { id: "glm5.3" },
        ],
      });
    },
  };
  const config = modelConfig({} as Database, crypto.randomUUID(), undefined, network);
  const app = new Hono<{ Variables: { userId: string } }>();
  app.use("*", async (c, next) => {
    c.set("userId", "tester");
    await next();
  });
  app.route("/models", config.routes);
  const post = (path: string, body: object) =>
    app.request(`/models/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const sarvam = { baseUrl: tokenBase, provider: "sarvam" };
  for (const apiKey of [undefined, key]) {
    const result = await post("discover", { ...sarvam, apiKey });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      models: ["deepseekv4-pro", "glm5.3"],
      provisioned: ["deepseekv4-pro"],
      other: [
        { id: "clef", label: "Decisions only" },
        { id: "sarvam-prism", label: "Decisions only" },
        { id: "embeddinggemma-2", label: "Embeddings only" },
      ],
    });
  }
  expect((await post("test", { ...sarvam, model: tokenModel })).status).toBe(400);
  expect((await post("discover", incoming)).status).toBe(400);
  expect(headers).toEqual(["public", key]);
});

test("Model URLs are HTTPS-only, without credentials or private DNS answers", async () => {
  for (const url of [
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com?q=x",
    "https://example.com/#abc",
    "https://localhost:1234",
    "https://a.local",
    "https://[::1]",
    "https://metadata.google.internal",
  ]) {
    expect(() => canonicalUrl(url, "custom")).toThrow();
  }
  expect(canonicalUrl(`${baseUrl}/chat/completions/`, "custom")).toBe(baseUrl);
  expect(() => canonicalUrl(baseUrl, "sarvam")).toThrow();
  for (const address of [
    "127.0.0.1",
    "10.0.0.1",
    "172.31.5.4",
    "169.254.169.254",
    "192.168.1.3",
    "100.64.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "fd00::",
    "2002:7f00:1::1",
    "2001:db8::1",
    "224.0.0.1",
  ]) {
    await expect(
      resolvePublic(baseUrl, { resolve: async () => ["8.8.8.8", address], send: fetch }),
    ).rejects.toThrow();
  }
  const normalized = canonicalUrl("https://0x7f000001/v1", "custom");
  await expect(
    resolvePublic(normalized, { resolve: async () => ["8.8.8.8"], send: fetch }),
  ).rejects.toThrow();
});

test("Custom requests pin approved addresses, refuse redirects and limit response size", async () => {
  let sent = 0;
  let ips = ["8.8.4.4"];
  const send = modelTransport(baseUrl, {
    resolve: async () => ips,
    send: async (url, init?: BunFetchRequestInit) => {
      sent++;
      expect(String(url)).toBe("https://8.8.4.4/v1/models");
      expect(new Headers(init?.headers).get("host")).toBe("chat.example.com");
      expect(init?.tls).toMatchObject({ serverName: "chat.example.com", rejectUnauthorized: true });
      expect(init?.redirect).toBe("error");
      return sent === 1
        ? Response.redirect("https://127.0.0.1")
        : new Response(new Uint8Array(2097153));
    },
  });
  const url = `${baseUrl}/models`;
  await expect(send(url)).rejects.toThrow("Request failed");
  await expect(send(url)).rejects.toThrow("too large");
  await expect(send(`${baseUrl}/other`)).rejects.toThrow("Invalid endpoint");
  ips = ["169.254.169.254"];
  await expect(send(url)).rejects.toThrow("public");
  expect(sent).toBe(2);
});
test("Server assistant chat defaults to the documented Token Factory model", async () => {
  const ai = assistant(
    { SARVAM_MODELS_API_KEY: key, BOLI_AI_USER_IDS: "allowed" },
    async (url, init) => {
      expect(String(url)).toBe("https://api.sarvam.ai/v2/chat/completions");
      expect(new Headers(init?.headers).get("api-subscription-key")).toBe(key);
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("deepseekv4.1-flash-1214");
      expect(body.reasoning_effort).toBe("none");
      expect(body.messages.slice(1)).toEqual(messages);
      return reply("Try a brief introduction.");
    },
  );
  expect(await ai?.chat(messages, signal)).toBe("Try a brief introduction.");
});
test.skipIf(!process.env.TEST_DATABASE_URL)(
  "Model profiles are isolated, encrypted, selectable and used for chat and drafts",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const uid = crypto.randomUUID();
    const other = crypto.randomUUID();
    const secret = crypto.randomUUID();
    const form = {
      title: "Water",
      language: "English",
      fields: [{ id: "q1", kind: "yesno", text: "Is water available?" }],
    };
    const input = proposalRequest.parse({
      prompt: "Draft a water survey",
      current: { title: "", language: "English", fields: [] },
    });
    const calls: string[] = [];
    let fail = false;
    const network: ModelNetwork = {
      resolve: async () => ["8.8.8.8"],
      send: async (url, init) => {
        calls.push(String(url));
        if (fail) return new Response(key, { status: 400 });
        const headers = new Headers(init?.headers);
        if (String(url).startsWith(tokenBase)) {
          expect(headers.get("api-subscription-key")).toBe(key);
          expect(headers.has("authorization")).toBeFalse();
          expect(JSON.parse(String(init?.body)).model).toBe(tokenModel);
          return reply("OK");
        }
        expect(headers.get("Authorization")).toBe(`Bearer ${key}`);
        if (String(url).endsWith("/models"))
          return Response.json({
            data: [
              { id: model },
              { id: model },
              { id: "disabled", disabled: true },
              { id: key },
              { id: "text-embedding-3" },
            ],
          });
        const body = JSON.parse(String(init?.body));
        if (body.model === "gpt-5.1") {
          expect(body.reasoning_effort).toBe("medium");
          return reply("Catalog model");
        }
        expect(body.model).toBe(model);
        return reply(body.response_format ? JSON.stringify(form) : "OK");
      },
    };
    try {
      await migrate(db);
      await db
        .insert(user)
        .values([uid, other].map((id) => ({ id, email: `${id}@example.com`, name: "tester" })));
      const ai = assistant({ SARVAM_MODELS_API_KEY: key, BOLI_AI_USER_IDS: uid }, network.send);
      const config = modelConfig(db, secret, ai, network);
      const app = new Hono<{ Variables: { userId: string } }>();
      app.use("*", async (c, next) => {
        c.set("userId", c.req.header("user") ?? uid);
        await next();
      });
      app.route("/models", config.routes);
      async function request(path: string, body?: object, status = 200, id = uid) {
        const response = await app.request(`/models${path}`, {
          method: body ? "POST" : "GET",
          headers: { user: id, "Content-Type": "application/json" },
          body: body && JSON.stringify(body),
        });
        const text = await response.text();
        expect(text).not.toContain(key);
        expect(text).not.toContain("encryptedKey");
        expect(response.status).toBe(status);
        return JSON.parse(text);
      }
      expect(await request("")).toEqual({
        available: true,
        speechDefault: true,
        models: [],
        defaultName: "DeepSeek V4.1 Flash 1214",
        defaultConnection: { provider: "sarvam", model: tokenModel, baseUrl: tokenBase },
      });
      expect(await request("", undefined, 200, other)).toEqual({
        available: true,
        speechDefault: false,
        models: [],
      });
      await request("", incoming, 400);
      await request("", { ...incoming, provider: "sarvam", apiKey: key }, 400);
      const custom = (await request("", { ...incoming, apiKey: key })).models[0];
      expect(custom).toMatchObject({ ...incoming, active: true });
      expect(calls).toEqual([]);
      const [stored] = await db.select().from(modelProfiles).where(eq(modelProfiles.userId, uid));
      expect(stored?.encryptedKey).not.toContain(key);
      expect(await config.active(uid)).toEqual(custom);
      expect(await modelConfig(db, "").active(uid)).toBeUndefined();
      expect(await config.speech(uid)).toBeUndefined();
      expect(await request("/test", custom)).toEqual({ ok: true });
      expect(await request("/discover", custom)).toEqual({ models: [model] });
      expect(await config.chat(uid, custom.id, messages, signal)).toBe("OK");
      expect(await config.propose(uid, custom.id, input, signal)).toMatchObject(form);
      expect(await config.propose(uid, custom.id, input, signal)).toBeNull();
      expect(calls.length).toBe(4);
      const moved = { ...custom, baseUrl: "https://other.example.com" };
      for (const path of ["", "/test", "/discover"]) {
        await request(path, moved, 400);
        await request(path, custom, 404, other);
      }
      await request(`/${custom.id}/activate`, {}, 404, other);
      await request(`/${custom.id}/delete`, {}, 404, other);
      await expect(config.chat(other, custom.id, messages, signal)).rejects.toThrow();
      await expect(
        modelConfig(db, crypto.randomUUID(), ai, network).chat(uid, custom.id, messages, signal),
      ).rejects.toThrow();
      expect(calls.length).toBe(4);
      const target = {
        profile: custom.id,
        endpoint: baseUrl,
        provider: "custom",
        model: "gpt-5.1",
        override: true,
      } as const;
      const chatWith = (endpoint: string) =>
        config.chat(uid, custom.id, messages, signal, true, undefined, target.model, {
          target: { ...target, endpoint },
          effort: "medium",
        });
      expect(await chatWith(baseUrl)).toBe("Catalog model");
      await expect(chatWith("https://other.example.com")).rejects.toThrow();
      expect((await config.active(uid))?.model).toBe(model);
      fail = true;
      await request("/test", custom, 502);
      fail = false;
      expect((await request("", { ...custom, name: "Renamed" })).models[0]).toMatchObject({
        id: custom.id,
        name: "Renamed",
      });
      const sarvam = (
        await request("", {
          provider: "sarvam",
          name: "DeepSeek",
          model: tokenModel,
          baseUrl: tokenBase,
          apiKey: key,
        })
      ).models[1];
      expect(sarvam.active).toBeFalse();
      expect(sarvam.speech).toBeTrue();
      expect(await config.hasSpeech(uid)).toBeTrue();
      expect(await config.hasSpeech(other)).toBeFalse();
      expect((await config.active(uid))?.id).toBe(custom.id);
      const copy = { ...sarvam, id: undefined, copyId: sarvam.id, name: "Backup" };
      await request("", copy, 404, other);
      await request("", { ...copy, provider: "custom", baseUrl }, 400);
      const backup = (await request("", copy)).models[2];
      expect(backup.speech).toBeFalse();
      expect(backup.id).not.toBe(sarvam.id);
      await request("/test", backup);
      await request(`/${backup.id}/speech`, {}, 404, other);
      await request(`/${custom.id}/speech`, {}, 404);
      expect(await config.hasSpeech(uid)).toBeTrue();
      const switched = await request(`/${backup.id}/speech`, {});
      expect(switched.models[1].speech).toBeFalse();
      expect(switched.models[2].speech).toBeTrue();
      expect((await config.active(uid))?.id).toBe(custom.id);
      await request("/speech/reset", {});
      expect(await config.hasSpeech(uid)).toBeFalse();
      expect(await config.speech(uid)).toBeUndefined();
      await request(`/${backup.id}/delete`, {});
      await request(`/${sarvam.id}/activate`, {});
      expect((await config.active(uid))?.id).toBe(sarvam.id);
      expect(await config.speech(uid)).toBeUndefined();
      await request(`/${sarvam.id}/speech`, {});
      expect(await config.speech(uid)).toBeDefined();
      await expect(config.chat(uid, custom.id, messages, signal)).rejects.toThrow();
      expect(await config.chat(uid, custom.id, messages, signal, true)).toBe("OK");
      await expect(config.chat(other, custom.id, messages, signal, true)).rejects.toThrow();
      expect((await config.active(uid))?.id).toBe(sarvam.id);
      expect(await config.chat(uid, sarvam.id, messages, signal)).toBe("OK");
      await request("/reset", {});
      expect(await config.active(uid)).toBeUndefined();
      expect(await config.hasSpeech(uid)).toBeTrue();
      await request(`/${sarvam.id}/delete`, {});
      expect(await config.hasSpeech(uid)).toBeFalse();
      const replacement = (await request("", { ...moved, apiKey: key })).models[0];
      expect(replacement.id).not.toBe(custom.id);
      await request(`/${custom.id}/activate`, {}, 404);
      await request(`/${replacement.id}/delete`, {});
      expect((await request("")).models).toEqual([]);
    } finally {
      await db.delete(user).where(inArray(user.id, [uid, other]));
      await db.$client.close();
    }
  },
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "task choices save together, bind requests to the displayed model and respect account boundaries",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const uid = crypto.randomUUID();
    const other = crypto.randomUUID();
    const secret = crypto.randomUUID();
    const sent: string[] = [];
    const form = {
      title: "Water",
      language: "English",
      fields: [{ id: "q1", kind: "yesno", text: "Is water available?" }],
    };
    const network: ModelNetwork = {
      resolve: async () => ["8.8.8.8"],
      send: async (url, init) => {
        const body = JSON.parse(String(init?.body));
        sent.push(body.model);
        if (String(url).startsWith("https://api.sarvam.ai/")) {
          expect(new Headers(init?.headers).get("api-subscription-key")).toBe("voice-key");
          if (String(url).endsWith("/chat/completions")) return reply("OK");
          if (String(url).endsWith("/translate"))
            return Response.json({ translated_text: `T ${body.input}` });
          return Response.json({ audios: ["SUQz"] });
        }
        expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${key}`);
        if (body.model === "draft-json") return reply(JSON.stringify(form));
        if (body.model === "interpret")
          return reply(JSON.stringify({ action: "answer", answer: "Yes", reply: "OK" }));
        if (body.model === "insights") {
          expect(JSON.parse(body.messages[1].content).rows).toEqual([["Yes", null]]);
          return reply(
            JSON.stringify({ summary: "One answer", answers: [["Yes", null]], findings: [] }),
          );
        }
        return reply("OK");
      },
    };
    try {
      await migrate(db);
      await db
        .insert(user)
        .values([uid, other].map((id) => ({ id, email: `${id}@example.com`, name: "test" })));
      const config = modelConfig(db, secret, undefined, network);
      const app = new Hono<{ Variables: { userId: string } }>();
      app.use("*", async (c, next) => {
        c.set("userId", c.req.header("user") ?? uid);
        await next();
      });
      app.route("/models", config.routes);
      app.route("/demo", demoRoutes(undefined, config.speech, config.analysis));
      async function post(path: string, data: object, status = 200, account = uid) {
        const response = await app.request(path, {
          method: "POST",
          headers: { user: account, "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        expect(response.status).toBe(status);
        return response;
      }
      const add = async (data: object, account = uid) =>
        ((await (await post("/models", data, 200, account)).json()) as Directory).models.at(-1)
          ?.id as string;
      const id = await add({ ...incoming, apiKey: key });
      const voice = await add({
        provider: "sarvam",
        model: tokenModel,
        name: "Voice",
        apiKey: "voice-key",
        baseUrl: tokenBase,
      });
      const foreign = await add({ ...incoming, apiKey: key }, other);
      const choice = (model: string) => ({ id, model });
      const prefs = {
        active: voice,
        activeModel: "sarvam-105b",
        speech: voice,
        tasks: {
          auto: choice("actions"),
          chat: choice("talk"),
          draft: choice("draft-json"),
          report: choice("insights"),
          turn: choice("interpret"),
        },
        voice: {
          speak: "bulbul:v4-pro",
          audio: "bulbul:v4-flash",
          translate: "sarvam-translate:v1",
        },
      };
      await post("/models/settings", prefs);
      const reload = modelConfig(db, secret, undefined, network);
      expect(modelSettings((await reload.directory(uid)).models)).toEqual(prefs);
      await post(
        "/models/settings",
        { ...prefs, active: id, tasks: { draft: { id: foreign, model } } },
        404,
      );
      await post("/models/settings", { ...prefs, speech: id }, 404);
      await post("/models/settings", { ...prefs, active: foreign }, 404);
      await post("/models/settings", { ...prefs, active: null }, 400);
      await post("/models/settings", { ...prefs, activeModel: "bad id" }, 400);
      await post("/models/settings", { ...prefs, tasks: { unsupported: choice("x") } }, 400);
      await post("/models/settings", { ...prefs, voice: { ...prefs.voice, speak: "chat" } }, 400);
      await post("/models/settings", { ...prefs, tasks: { chat: choice("bad id") } }, 400);
      expect(modelSettings((await reload.directory(uid)).models)).toEqual(prefs);
      expect((await reload.active(uid, "chat"))?.model).toBe("talk");
      expect((await reload.active(other, "chat"))?.model).toBe(model);
      await expect(
        reload.chat(uid, id, messages, signal, false, undefined, "stale"),
      ).rejects.toThrow();
      await post("/demo/turn", { selection: choice("old") }, 409);
      await post("/demo/report", {}, 409);
      expect(sent).toEqual([]);
      await reload.chat(uid, id, messages, signal, false, undefined, "actions");
      const current = { title: "", language: "English" as const, fields: [] };
      const turn = assistantTurn(db, uid, { mode: "chat", current, messages }, false);
      await reload.chat(uid, id, messages, signal, false, turn, "talk");
      await reload.chat(uid, id, messages, signal, true);
      await reload.propose(
        uid,
        id,
        { prompt: "Draft a survey about water", current },
        signal,
        false,
        "draft-json",
      );
      await post("/demo/turn", {
        selection: prefs.tasks.turn,
        language: "English",
        question: form.fields[0],
        transcript: "Yes",
      });
      await post("/demo/report", {
        selection: prefs.tasks.report,
        form: { ...form, fields: [...form.fields, { id: "q2", text: "Phone", kind: "phone" }] },
        rows: [["Yes", "5551234567"]],
      });
      expect(sent).toEqual(["actions", "talk", model, "draft-json", "interpret", "insights"]);
      const clip = { text: "Hello", language: "English" };
      await post("/demo/speak", clip);
      await post("/demo/speak", { ...clip, pro: true });
      await post("/demo/translate", { form, target: "Hindi" });
      expect(sent.slice(6, 8)).toEqual(["bulbul:v4-pro", "bulbul:v4-flash"]);
      expect(new Set(sent.slice(8))).toEqual(new Set(["sarvam-translate:v1"]));
      // Changing the assistant default leaves the saved profile, key and explicit task choices intact.
      const partial = { ...prefs, tasks: { chat: prefs.tasks.chat } };
      await post("/models/settings", partial);
      const { models } = await reload.directory(uid);
      expect(models).toHaveLength(2);
      expect(models.find((row) => row.id === voice)?.model).toBe(tokenModel);
      expect(modelSettings(models)).toEqual(partial);
      expect((await reload.active(uid))?.model).toBe(prefs.activeModel);
      expect((await reload.active(uid, "draft"))?.model).toBe(prefs.activeModel);
      expect((await reload.active(uid, "chat"))?.model).toBe("talk");
      await expect(
        reload.chat(uid, voice, messages, signal, false, undefined, tokenModel),
      ).rejects.toThrow();
      await reload.chat(uid, voice, messages, signal, false, undefined, prefs.activeModel);
      await reload.chat(uid, voice, messages, signal, true);
      expect(sent.slice(-2)).toEqual([prefs.activeModel, tokenModel]);
      await post("/models/settings", { ...partial, activeModel: tokenModel });
      expect(modelSettings((await reload.directory(uid)).models).activeModel).toBeUndefined();
      await post("/models/settings", partial);
      await post("/models/reset", {});
      await post(`/models/${voice}/activate`, {});
      expect((await reload.active(uid))?.model).toBe(tokenModel);
      expect((await reload.active(uid, "chat"))?.model).toBe("talk");
      expect(modelSettings((await reload.directory(uid)).models).voice).toEqual(prefs.voice);
      await post(`/models/${id}/delete`, {});
      expect((await reload.active(uid, "chat"))?.id).toBe(voice);
      await post("/demo/report", { selection: prefs.tasks.report }, 409);
      expect(modelSettings((await reload.directory(uid)).models).tasks).toEqual({});
    } finally {
      await db.delete(user).where(inArray(user.id, [uid, other]));
      await db.$client.close();
    }
  },
);
