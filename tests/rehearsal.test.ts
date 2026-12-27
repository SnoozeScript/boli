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
import { blank } from "../src/builder";
import { type RehearsalGrant, rehearsalBase } from "../src/rehearsal";
import type { Database } from "../src/server/db";
import { rehearsalRoutes, rehearsalWebsocket } from "../src/server/rehearsal";

const origin = "https://boli.example";
const provider = "wss://apps.sarvam.ai/signed?signature=private";
const form = {
  title: "Travel",
  language: "Hindi",
  fields: [{ ...blank("May I ask?", "consent"), kind: "yesno" }, blank("Where?", "destination")],
};
const config = {
  SARVAM_API_KEY: "private-key",
  SARVAM_ORG_ID: "org",
  SARVAM_WORKSPACE_ID: "workspace",
  SARVAM_APP_ID: "agent",
  SARVAM_APP_VERSION: "9",
  LIVE_CALLS: "false",
};
const path = "/orgs/org/workspaces/workspace/apps/agent/url";
const sdk = `${path}?interaction_type=call&version=9`;

function mockRehearsal(url = provider, options: NodeJS.ProcessEnv = {}) {
  const app = new Hono<{ Variables: { userId: string } }>();
  const requested: { url: string; headers: Headers }[] = [];
  const sessions: unknown[] = [];
  const outgoing: string[] = [];
  const incoming: string[] = [];
  let target: URL | undefined;
  let closed = false;
  type Relay = Parameters<NonNullable<typeof rehearsalWebsocket.open>>[0];
  let client!: Relay;
  const upstream = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    send(value: string) {
      outgoing.push(value);
    },
    close() {
      closed = true;
    },
  } as unknown as WebSocket;
  const request = (async (resource, init) => {
    requested.push({ url: String(resource), headers: new Headers(init?.headers) });
    return Response.json({ url, reference_id: "private-id" });
  }) as typeof fetch;
  app.use("*", async (c, next) => {
    c.set("userId", c.req.header("test-user") ?? "operator");
    await next();
  });
  app.route(
    rehearsalBase,
    rehearsalRoutes({} as Database, "operator", { ...config, ...options }, origin, {
      request,
      connect(value) {
        target = value;
        return upstream;
      },
      async prepare(_db, input) {
        sessions.push(input);
      },
    }),
  );
  const get = (suffix: string, headers: Record<string, string> = {}) =>
    app.request(
      rehearsalBase + suffix,
      { headers },
      {
        upgrade(_request: Request, { data }: { data: Relay["data"] }) {
          client = {
            data,
            send(value: string) {
              incoming.push(value);
            },
            close() {
              rehearsalWebsocket.close?.(client, 1000, "");
            },
          } as unknown as Relay;
          rehearsalWebsocket.open?.(client);
          return true;
        },
      },
    );
  const create = (values: object = {}, user = "operator", action = "sessions") =>
    app.request(`${rehearsalBase}/${action}`, {
      method: "POST",
      headers: { "test-user": user },
      body: JSON.stringify({ form, version: 9, ...values }),
    });
  async function issue(values: object = {}) {
    const grant = (await (await create(values)).json()) as RehearsalGrant;
    return { "X-Boli-Rehearsal": grant.grant };
  }
  return {
    get,
    create,
    consoleTest: (values: object = {}, user = "operator") => create(values, user, "console"),
    issue,
    requested,
    sessions,
    outgoing,
    incoming,
    get target() {
      return target;
    },
    get closed() {
      return closed;
    },
    send(frame: object) {
      rehearsalWebsocket.message?.(client, JSON.stringify(frame));
    },
    receive(frame: object) {
      upstream.onmessage?.(new MessageEvent("message", { data: JSON.stringify(frame) }));
    },
  };
}

test("operator console tests mint short-lived practice IDs before tool rollout without contacting Sarvam", async () => {
  expect((await mockRehearsal().consoleTest()).status).toBe(403);
  const api = mockRehearsal(provider, { SARVAM_TOOL_SECRET: "mock".repeat(8) });
  expect(await (await api.get("")).json()).toEqual({
    version: 9,
    turnTools: false,
    consoleTest: true,
  });
  expect((await api.consoleTest({}, "other")).status).toBe(403);
  expect((await api.consoleTest({ version: 8 })).status).toBe(409);
  expect((await api.consoleTest({ form: {} })).status).toBe(400);
  expect((await api.consoleTest({ participationFieldId: "destination" })).status).toBe(400);
  const start = Date.now();
  const result = (await (await api.consoleTest({ participationFieldId: "consent" })).json()) as {
    runId: string;
  };
  expect(Object.keys(result)).toEqual(["runId"]);
  expect(result.runId).toMatch(/^[0-9a-f-]{36}$/);
  expect(api.sessions[0]).toMatchObject({
    mode: "practice",
    runId: result.runId,
    participationFieldId: "consent",
    survey: form,
  });
  const expiry = (api.sessions[0] as { expiresAt: Date }).expiresAt.getTime();
  expect(expiry).toBeGreaterThanOrEqual(start + 1_200_000);
  expect(expiry).toBeLessThanOrEqual(Date.now() + 1_200_000);
  for (let i = 0; i < 4; i++) expect((await api.consoleTest()).status).toBe(200);
  expect((await api.consoleTest()).status).toBe(429);
  expect(api.requested).toHaveLength(0);
  expect(api.target).toBeUndefined();
});

test("only the configured operator can request a microphone rehearsal, even without phone dialing", async () => {
  const api = mockRehearsal();
  expect(await (await api.get("")).json()).toEqual({ version: 9, turnTools: false });
  expect(await (await api.get("", { "test-user": "other" })).json()).toEqual({});
  expect((await api.create({}, "other")).status).toBe(403);
  expect((await api.create({ target: "other" })).status).toBe(400);
  expect((await api.create({ version: 8 })).status).toBe(409);
  expect((await api.create({ form: { ...form, language: "Bodo" } })).status).toBe(400);
  expect((await api.create({ participationFieldId: "destination" })).status).toBe(400);
  for (let i = 0; i < 5; i++) expect((await api.create()).status).toBe(200);
  expect((await api.create()).status).toBe(429);
  expect(api.requested).toHaveLength(0);
  for (const config of [
    { SARVAM_REHEARSAL: "false" },
    { SARVAM_TURN_TOOLS: "true" },
    { SARVAM_APP_VERSION: "" },
    { SARVAM_APP_ID: "../invalid" },
  ])
    expect((await mockRehearsal(provider, config).create()).status).toBe(403);
});

test("grants are single use and only sign the configured provider URL and version", async () => {
  const api = mockRehearsal();
  const headers = await api.issue();
  expect((await api.get(sdk, { ...headers, "test-user": "other" })).status).toBe(403);
  expect((await api.get(sdk.replace("agent", "unknown"), headers)).status).toBe(404);
  expect((await api.get(sdk.replace("call", "chat"), headers)).status).toBe(403);
  expect((await api.get(sdk.replace("9", "12"), headers)).status).toBe(403);
  expect(api.requested).toHaveLength(0);
  const signed = await api.get(sdk, headers);
  expect(signed.status).toBe(200);
  const payload = await signed.text();
  expect(payload).not.toContain("private");
  expect(payload).toContain("wss://boli.example/api/workspace/rehearsal/stream/");
  expect(api.requested[0]?.url).toBe(`https://apps.sarvam.ai/api/app-runtime${sdk}`);
  expect(api.requested[0]?.headers.get("x-api-key")).toBe(config.SARVAM_API_KEY);
  expect((await api.get(sdk, headers)).status).toBe(403);
  expect(api.sessions).toHaveLength(0);
});

test("untrusted upstream URLs are discarded without leaking provider diagnostics", async () => {
  for (const url of [
    "ws://apps.sarvam.ai",
    "wss://sarvam.ai.example.org",
    "wss://private@apps.sarvam.ai",
  ]) {
    const api = mockRehearsal(url);
    const result = await api.get(sdk, await api.issue());
    expect(result.status).toBe(502);
    expect(await result.text()).not.toContain("private");
  }
});

test("a proxy socket pins survey inputs, isolates practice, relays speech and rejects client overrides", async () => {
  const api = mockRehearsal(provider, {
    SARVAM_TURN_TOOLS: "true",
    SARVAM_TOOL_SECRET: "mock".repeat(8),
  });
  expect((await api.create({ participationFieldId: "destination" })).status).toBe(400);
  const signed = await api.get(sdk, await api.issue({ participationFieldId: "consent" }));
  const ticket = (await signed.json()) as { reference_id: string };
  const path = `/stream/${ticket.reference_id}`;
  const headers = { origin, upgrade: "websocket" };
  expect((await api.get(path, { ...headers, origin: "https://foreign.example" })).status).toBe(403);
  expect((await api.get(path, headers)).status).toBe(200);
  expect((await api.create()).status).toBe(409);
  expect(api.target?.origin).toBe("wss://apps.sarvam.ai");
  expect(api.target?.searchParams.get("interaction_type")).toBe("call");
  expect(api.target?.searchParams.get("input_sample_rate")).toBe("16000");
  api.send({
    type: "client.action.interaction_start",
    initial_language_name: "Bodo",
    agent_variables: { boli_run_id: "other" },
  });
  const start = JSON.parse(api.outgoing[0] ?? "{}");
  expect(start.initial_language_name).toBe("Hindi");
  expect(start.agent_variables.survey_title).toBe(form.title);
  expect(start.agent_variables.boli_run_id).not.toBe("other");
  expect(api.sessions[0]).toMatchObject({
    mode: "practice",
    runId: start.agent_variables.boli_run_id,
    participationFieldId: "consent",
  });
  api.receive({
    type: "server.action.interaction_connected",
    agent_variables: { private: "private" },
  });
  api.receive({ type: "server.event.tool_call", details: "private" });
  api.receive({ type: "server.event.transcription", content: "Hello", role: "bot" });
  api.receive({ type: "server.event.user_interrupt" });
  api.receive({ type: "server.media.audio_chunk", audio_base64: "AAE=" });
  expect(api.incoming).toHaveLength(4);
  expect(api.incoming.join("")).toContain("Hello");
  expect(api.incoming.join("")).not.toContain("private");
  api.send({ type: "client.media.audio_chunk", audio_base64: "AAAA", sample_rate: 8000 });
  expect(JSON.parse(api.outgoing[1] ?? "{}")).toMatchObject({
    sample_rate: 16000,
    audio_base64: "AAAA",
  });
  api.send({ type: "client.action.variable_update" });
  expect(api.closed).toBe(true);
  expect((await api.get(path, headers)).status).toBe(403);
  expect((await api.create()).status).toBe(200);
});

test("installed Web SDK uses the local grant and streams microphone, audio, transcripts and interruptions", async () => {
  const client = new Worker(new URL("./fixtures/rehearsal-worker.ts", import.meta.url));
  const events: object[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      client.onerror = (e) => reject(new Error(e.message));
      client.onmessage = ({ data }) => {
        events.push(data);
        switch (data.type) {
          case "ready":
            client.postMessage({
              type: "start",
              settings: {
                grant: "test-grant",
                org_id: "org",
                workspace_id: "workspace",
                app_id: "agent",
                version: 9,
              },
            });
            break;
          case "audio":
            client.postMessage({ type: "audio", pcm: new Uint8Array([1, 2]) });
            break;
          case "interrupt":
            client.postMessage({ type: "stop" });
            break;
          case "closed":
            resolve();
            break;
          case "error":
            reject(new Error("Unexpected agent failure"));
            break;
        }
      };
    });
    expect(events).toContainEqual({
      type: "signed",
      url: `${rehearsalBase}${sdk}`,
      headers: { "X-API-Key": "", "X-Boli-Rehearsal": "test-grant" },
    });
    expect(events).toContainEqual({ type: "state", state: "listening" });
    expect(events).toContainEqual({ type: "line", user: true, text: "Fine" });
    expect(events).toContainEqual({ type: "line", user: false, text: "How are you?" });
    expect(events).toContainEqual({ type: "audio", pcm: new Uint8Array([0, 1]) });
    expect(events).toContainEqual({ type: "interrupt" });
    expect(JSON.stringify(events)).toContain('"audio_base64":"AQI="');
  } finally {
    client.terminate();
  }
});

test("a streamed greeting enables the microphone even without an explicit connection event", async () => {
  const api = mockRehearsal();
  const signed = await api.get(sdk, await api.issue());
  const ticket = (await signed.json()) as { reference_id: string };
  await api.get(`/stream/${ticket.reference_id}`, { origin, upgrade: "websocket" });
  api.send({ type: "client.action.interaction_start" });
  const sample = { type: "client.media.audio_chunk", audio_base64: "AAE=" };
  api.send(sample);
  expect(api.outgoing).toHaveLength(1);
  api.receive({ type: "server.media.audio_chunk", audio_base64: "AAA=", status: "pending" });
  api.receive({ type: "server.action.interaction_connected" });
  api.send(sample);
  expect(api.incoming.map((s) => JSON.parse(s).type)).toEqual([
    "server.action.interaction_connected",
    "server.media.audio_chunk",
  ]);
  expect(api.outgoing).toHaveLength(2);
  expect(JSON.parse(api.outgoing[1] ?? "{}")).toMatchObject(sample);
  api.send({ type: "client.action.interaction_end" });
});
