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
import { Hono } from "hono";
import { proposalRequest } from "../src/assistant";
import { field } from "../src/builder";
import { assistant } from "../src/server/assistant";
import { demoRoutes } from "../src/server/demo";
import type { Send } from "../src/server/sarvam-models";
import { previewParts } from "../src/voice-survey";

const key = "mock-models-key";
const env = { SARVAM_MODELS_API_KEY: key, BOLI_AI_USER_IDS: "qa" };
const input = proposalRequest.parse({
  current: { language: "Hindi", title: "", fields: [], ownerId: "private-sentinel" },
  prompt: "Ask about drinking water",
  calls: ["private-sentinel"],
});
const result = {
  title: "पानी",
  language: "Hindi",
  fields: [{ id: "q1", kind: "yesno", text: "क्या पानी आया?" }],
};
function completion(value: unknown) {
  return Response.json({
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: JSON.stringify(value) },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 16, completion_tokens: 20, total_tokens: 36 },
  });
}
test("Sarvam uses the AI SDK v2 chat endpoint in JSON mode with no response history", async () => {
  let calls = 0;
  const send = async (url: RequestInfo | URL, init?: RequestInit) => {
    calls++;
    expect(String(url)).toBe("https://api.sarvam.ai/v2/chat/completions");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("api-subscription-key")).toBe(key);
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("deepseekv4.1-flash-1214");
    expect(body.reasoning_effort).toBe("none");
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.schema.properties.fields.type).toBe("array");
    expect(body.response_format.json_schema.schema.properties.language.const).toBe("Hindi");
    expect(body.messages[0].role).toBe("system");
    expect(JSON.parse(body.messages[1].content)).toEqual(input);
    expect(JSON.stringify(body)).not.toContain("private-sentinel");
    return completion(result);
  };
  const ai = assistant({ ...env, BOLI_AI_API_KEY: "other-provider" }, send);
  expect(ai?.provider).toBe("Sarvam");
  if (!ai) throw new Error("Missing provider");
  await expect(ai.propose("other", input)).rejects.toThrow();
  expect(await ai.propose("qa", input)).toMatchObject(result);
  expect(await ai.propose("qa", input)).toBeNull();
  expect(calls).toBe(1);
});
test("Sarvam invalid proposals and provider errors fail without retries or provider fallback", async () => {
  const replies = [
    completion({ ...result, language: "English" }),
    completion({ ...result, fields: [] }),
    Response.json({ error: "busy" }, { status: 503 }),
  ];
  let calls = 0;
  const send = async () => replies[calls++] ?? Response.error();
  for (const _ of replies) {
    const ai = assistant({ ...env, BOLI_AI_API_KEY: "unused-fallback" }, send);
    if (!ai) throw new Error("Missing provider");
    await expect(ai.propose("qa", input)).rejects.toThrow();
  }
  expect(calls).toBe(3);
  expect(
    assistant({ SARVAM_API_KEY: "voice-agents-only", BOLI_AI_USER_IDS: "qa" }),
  ).toBeUndefined();
  expect(assistant({ SARVAM_MODELS_API_KEY: key })).toBeUndefined();
});
function demo(send: Send, user = "qa") {
  const app = new Hono<{ Variables: { userId: string } }>();
  app.use("*", async (c, next) => {
    c.set("userId", user);
    await next();
  });
  return app.route("/demo", demoRoutes(assistant(env, send)));
}
function speak(language = "Odia", text = "ପାଣି") {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language, text }),
  };
}
const clip = {
  method: "POST",
  headers: { "Content-Type": "audio/webm;codecs=opus" },
  body: new Uint8Array([1, 2, 3]),
};
test("Bulbul returns MP3 bytes and Saaras receives the browser capture as multipart audio", async () => {
  const sent: string[] = [];
  const send = async (url: RequestInfo | URL, init?: RequestInit) => {
    sent.push(String(url));
    expect(new Headers(init?.headers).get("api-subscription-key")).toBe(key);
    expect(init?.redirect).toBe("error");
    if (init?.body instanceof FormData) {
      const body = init.body;
      expect(body.get("language_code")).toBe("unknown");
      expect(body.get("mode")).toBe("transcribe");
      expect(body.get("model")).toBe("saaras:v4");
      const file = body.get("file") as File;
      expect(file.name).toBe("answer.webm");
      expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual([1, 2, 3]);
      return Response.json({
        transcript: " হয় ",
        language_code: "as-IN",
        request_id: "not-for-browser",
      });
    }
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "bulbul:v4-flash",
      speaker: "ipsita_or_customer",
      pace: 0.9,
      text: "ପାଣି",
      language_code: "od-IN",
      output_audio_codec: "mp3",
    });
    return Response.json({ audios: ["SUQz"] });
  };
  const app = demo(send);
  const playback = await app.request("/demo/speak", speak());
  expect(playback.headers.get("Content-Type")).toBe("audio/mpeg");
  expect(await playback.text()).toBe("ID3");
  const stt = await app.request("/demo/transcribe/Assamese", clip);
  expect(await stt.json()).toEqual({ transcript: "হয়", detected: "Assamese" });
  expect(sent).toEqual([
    "https://api.sarvam.ai/text-to-speech",
    "https://api.sarvam.ai/speech-to-text",
  ]);
});
test("speech access, locale, file and size checks run before contacting Sarvam", async () => {
  let calls = 0;
  const send = async () => {
    calls++;
    return Response.json({});
  };
  const app = demo(send);
  expect((await demo(send, "other").request("/demo/speak", speak())).status).toBe(403);
  expect((await app.request("/demo/speak", speak("Assamese"))).status).toBe(400);
  expect((await app.request("/demo/speak", speak("Hindi", "a".repeat(2401)))).status).toBe(400);
  expect((await app.request("/demo/transcribe/Unknown", clip)).status).toBe(400);
  expect((await app.request("/demo/transcribe/Hindi", speak())).status).toBe(400);
  expect((await app.request("/demo/transcribe/Hindi", { ...clip, body: "" })).status).toBe(400);
  expect(
    (
      await app.request("/demo/transcribe/Hindi", {
        ...clip,
        body: new Uint8Array(1024 * 1024 + 1),
      })
    ).status,
  ).toBe(400);
  expect(calls).toBe(0);
});
test("speech errors are redacted and voice requests are limited per user", async () => {
  let calls = 0;
  const send = async () => {
    calls++;
    if (calls === 1) return Response.json({ transcript: " " });
    return Response.json({ error: key }, { status: 401 });
  };
  const app = demo(send);
  expect((await app.request("/demo/transcribe/Hindi", clip)).status).toBe(422);
  const failed = await app.request("/demo/speak", speak());
  expect(failed.status).toBe(502);
  expect(await failed.text()).not.toContain(key);
  for (let i = 2; i < 30; i++) await app.request("/demo/speak", speak());
  expect((await app.request("/demo/speak", speak())).status).toBe(429);
  expect(calls).toBe(30);
});

function jsonPost(body: unknown) {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
test("Bulbul Pro accepts an explicit null warnings field in a successful response", async () => {
  const app = demo(async () =>
    Response.json({ audios: ["SUQz"], request_id: "test-1", warnings: null }),
  );
  const response = await app.request(
    "/demo/speak",
    jsonPost({ language: "English", text: "Water", pro: true }),
  );
  expect(response.headers.get("X-Voice-Warnings")).toBe("0");
  expect(await response.text()).toBe("ID3");
});

test("Pro enforces the documented limit, forwards warnings, and explains access errors", async () => {
  let requests = 0;
  const app = demo(async (_, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("bulbul:v4-pro");
    expect(body.text.length).toBe(500);
    requests++;
    return requests === 1
      ? Response.json({ audios: ["SUQz"], request_id: "a-1", warnings: ["adjusted"] })
      : Response.json({ error: key }, { status: 422 });
  });
  const submit = (n: number) =>
    app.request("/demo/speak", jsonPost({ language: "English", text: "a".repeat(n), pro: true }));
  expect((await submit(501)).status).toBe(400);
  const response = await submit(500);
  expect(response.headers.get("X-Voice-Request")).toBe("a-1");
  expect(response.headers.get("X-Voice-Warnings")).toBe("1");
  expect((await submit(500)).status).toBe(422);
  expect(requests).toBe(2);
});
test("translation preserves choice references and switches model for extended languages", async () => {
  const form = {
    title: "Travel",
    language: "English",
    fields: [
      { id: "q1", text: "How?", kind: "single", options: ["Bus", "Walking"] },
      {
        id: "q2",
        text: "Fare?",
        kind: "number",
        rules: [{ source: "q1", op: "equals", value: "Bus" }],
      },
    ],
  };
  for (const target of ["Hindi", "Nepali"]) {
    const sent: string[] = [];
    const app = demo(async (url, init) => {
      expect(String(url)).toBe("https://api.sarvam.ai/translate");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe(target === "Hindi" ? "mayura:v1" : "sarvam-translate:v1");
      expect(body.mode).toBe("formal");
      expect(body.output_script).toBe(target === "Hindi" ? "fully-native" : undefined);
      sent.push(body.input);
      return Response.json({ translated_text: `T ${body.input}` });
    });
    const response = await app.request("/demo/translate", jsonPost({ form, target }));
    expect(await response.json()).toMatchObject({
      language: target,
      fields: [{ options: ["T Bus", "T Walking"] }, { rules: [{ value: "T Bus", source: "q1" }] }],
    });
    expect(sent.filter((t) => t === "Bus")).toHaveLength(1);
    expect((await app.request("/demo/translate", jsonPost({ form, target }))).status).toBe(429);
  }
});
test("conversational reasoning accepts valid suggestions and rejects invented options", async () => {
  let action = "answer",
    answer = "Yes";
  const app = demo(async (_, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("sarvam-105b-conversations");
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.schema.properties.action).toBeDefined();
    return completion({ action, answer, reply: "Thanks." });
  });
  const send = () =>
    app.request(
      "/demo/turn",
      jsonPost({
        language: "Hindi",
        detected: "English",
        transcript: "I did",
        question: result.fields[0],
      }),
    );
  expect(await (await send()).json()).toMatchObject({ answer: "Yes" });
  answer = "Maybe";
  expect((await send()).status).toBe(502);
  action = "clarify";
  expect(await (await send()).json()).toMatchObject({ answer: null });
});
test("insights suppress phone fields and refuse invented answers or sources", async () => {
  const form = {
    ...result,
    fields: [...result.fields, { id: "q2", text: "Phone", kind: "phone" }],
  };
  const report = {
    summary: "One response",
    answers: [["Yes", null]],
    findings: [{ text: "Water", rows: [1] }],
  };
  const send = (output: unknown, outputLanguage?: string) =>
    demo(async (_, init) => {
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("sarvam-105b");
      expect(body.messages[0].content).toContain(`observations in ${outputLanguage ?? "English"}.`);
      expect(body.response_format.type).toBe("json_schema");
      expect(body.response_format.json_schema.schema.properties.answers).toBeDefined();
      expect(JSON.parse(body.messages[1].content).rows).toEqual([["Yes", null]]);
      return completion(output);
    }).request("/demo/report", jsonPost({ form, outputLanguage, rows: [["Yes", "+12025550107"]] }));
  expect(await (await send(report)).json()).toEqual(report);
  expect((await send(report, "Sindhi")).status).toBe(200);
  expect((await send(report, "Unknown")).status).toBe(400);
  expect((await send({ ...report, answers: [["Yes", "fabricated"]] })).status).toBe(502);
  expect((await send({ ...report, findings: [{ text: "Water", rows: [2] }] })).status).toBe(502);
});

test("Pro clips keep long questions and each answer option intact in reading order", () => {
  const text = "a".repeat(400);
  const labels = Array.from({ length: 10 }, (_, i) => String(i).repeat(80));
  const question = field.parse({ id: "q", kind: "single", text, options: labels });
  const parts = previewParts(question, labels);
  expect(parts.length).toBe(3);
  expect(parts.every((p) => p.length <= 500)).toBe(true);
  expect(parts.join("\n")).toBe([text, ...labels].join("\n"));
});

test("a batch can translate the same branch into four languages without cooldown collisions", async () => {
  const form = {
    title: "Water",
    language: "English",
    fields: [
      { id: "q", text: "Supply?", kind: "single", options: ["Tap", "Well"] },
      {
        id: "r",
        text: "Which well?",
        kind: "text",
        rules: [{ source: "q", op: "equals", value: "Well" }],
      },
    ],
  };
  const app = demo(async (_, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body.source_language_code).toBe("en-IN");
    expect(body.input).not.toContain("-IN ");
    return Response.json({ translated_text: `${body.target_language_code} ${body.input}` });
  });
  for (const [target, code] of [
    ["Hindi", "hi"],
    ["Tamil", "ta"],
    ["Assamese", "as"],
    ["Kannada", "kn"],
  ]) {
    const res = await app.request("/demo/translate", jsonPost({ form, target }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      language: target,
      fields: [
        { options: [`${code}-IN Tap`, `${code}-IN Well`] },
        { rules: [{ source: "q", value: `${code}-IN Well` }] },
      ],
    });
  }
});

test("translation reports provider throttling and permits a retry without leaking provider text", async () => {
  const app = demo(async () => new Response("private diagnostics", { status: 429 }));
  for (let i = 0; i < 2; i++) {
    const res = await app.request("/demo/translate", jsonPost({ form: result, target: "English" }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: "Translation limit reached. Try again in a minute.",
    });
  }
});
