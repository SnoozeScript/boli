import { expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { proposalRequest } from "../src/assistant";
import { assistant, tokenBase, tokenModel } from "../src/server/assistant";
import { database, migrate } from "../src/server/db";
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
