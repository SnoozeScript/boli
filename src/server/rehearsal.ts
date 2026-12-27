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

import { Hono } from "hono";
import { z } from "zod";
import { agentQuestions } from "../agent-script";
import { canAskParticipation, formSchema, toDraft } from "../builder";
import { rehearsalBase, rehearsalLimit } from "../rehearsal";
import { type Draft, hasCalling } from "../shared";
import type { Database } from "./db";
import { createTurnSession } from "./turns";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const settings = z.object({
  SARVAM_API_KEY: z.string().trim().min(1),
  SARVAM_ORG_ID: id,
  SARVAM_WORKSPACE_ID: id,
  SARVAM_APP_ID: id,
  SARVAM_APP_VERSION: z.coerce.number().int().positive(),
});
const start = z.strictObject({
  form: formSchema,
  version: z.number().int().positive(),
  participationFieldId: z.string().min(1).max(128).optional(),
});
const grantTTL = 30_000;
const connectTimeout = 15_000;
const endpoint = "https://apps.sarvam.ai/api/app-runtime";
type Grant = {
  revision?: string;
  id: string;
  expires: number;
  survey: Draft;
  participationFieldId?: string;
};
type Ticket = { revision?: string; id: string; expires: number; target: URL; startFrame: string };
type Connect = (target: URL) => WebSocket;
type Stream = {
  ticket: Ticket;
  connect: Connect;
  release: () => void;
  upstream?: WebSocket;
  timeout?: ReturnType<typeof setTimeout>;
  started?: boolean;
  connected?: boolean;
  forwarded?: boolean;
};

// The provider's signed URL and the tool session ID stay on the server. Use the
// same PCM format and handshake as @sarvam/voice-agents-sdk/browser 0.0.42.
function targetURL(raw: string, user: string) {
  const target = new URL(raw);
  if (
    target.protocol !== "wss:" ||
    !target.hostname.endsWith(".sarvam.ai") ||
    target.port ||
    target.username ||
    target.password ||
    target.hash
  )
    throw new Error("Invalid agent connection");
  const query = new URLSearchParams({
    user_identifier: user,
    user_identifier_type: "custom",
    input_sample_rate: "16000",
    output_sample_rate: "16000",
    interaction_type: "call",
  });
  // Don't re-encode any of the signed query parameters.
  return new URL(`${target.href}${target.search ? "&" : "?"}${query}`);
}

function openStream(socket: Bun.ServerWebSocket<Stream>) {
  const session = socket.data;
  if (!session.started || session.forwarded || session.upstream?.readyState !== WebSocket.OPEN)
    return;
  session.forwarded = true;
  session.upstream.send(session.ticket.startFrame);
}

// Forward only media, transcript, and the control frames the SDK consumes.
// Other events can contain tools, agent variables or provider diagnostics.
function publicFrame(raw: string) {
  const { type, timestamp, audio_base64, format, sample_rate, status, role, content, event_id } =
    JSON.parse(raw);
  const base = { type, timestamp, origin: "server" };
  switch (type) {
    case "server.media.audio_chunk":
      return { ...base, audio_base64, format, sample_rate, status };
    case "server.event.transcription":
      if (typeof content === "string" && (role === "user" || role === "bot"))
        return { ...base, role, content: content.slice(0, 4000) };
      break;
    case "server.system.ping":
      return { ...base, event_id };
    case "server.action.interaction_connected":
    case "server.action.interaction_end":
    case "server.event.user_interrupt":
      return base;
  }
}

export const rehearsalWebsocket: Bun.WebSocketHandler<Stream> = {
  maxPayloadLength: 8192,
  idleTimeout: 25,
  backpressureLimit: 512 * 1024,
  closeOnBackpressureLimit: true,
  open(socket) {
    const session = socket.data;
    session.timeout = setTimeout(() => socket.close(1011), connectTimeout);
    try {
      const upstream = session.connect(session.ticket.target);
      session.upstream = upstream;
      upstream.onopen = () => openStream(socket);
      upstream.onerror = () => socket.close(1011);
      upstream.onclose = () => socket.close();
      upstream.onmessage = ({ data }) => {
        try {
          if (typeof data !== "string" || data.length > 512 * 1024) return socket.close(1009);
          const frame = publicFrame(data);
          if (!frame) return;
          // Some managed sessions begin streaming a greeting before (or
          // without) the SDK's connected event. Waiting for it indefinitely
          // would play the greeting while dropping every microphone frame.
          const acknowledged = frame.type === "server.action.interaction_connected";
          const audio =
            frame.type === "server.media.audio_chunk" &&
            "audio_base64" in frame &&
            typeof frame.audio_base64 === "string" &&
            frame.audio_base64.length > 0;
          if (acknowledged && session.connected) return;
          if ((acknowledged || audio) && session.forwarded && !session.connected) {
            session.connected = true;
            clearTimeout(session.timeout);
            session.timeout = setTimeout(() => socket.close(), rehearsalLimit * 1000);
            if (!acknowledged)
              socket.send(
                JSON.stringify({
                  type: "server.action.interaction_connected",
                  origin: "server",
                  timestamp: Date.now() / 1000,
                }),
              );
          }
          socket.send(JSON.stringify(frame));
        } catch {
          socket.close(1011);
        }
      };
    } catch {
      socket.close(1011);
    }
  },
  message(socket, raw) {
    if (typeof raw !== "string") return socket.close(1003);
    const session = socket.data;
    try {
      const { type, audio_base64, event_id } = JSON.parse(raw);
      if (!session.started) {
        if (type !== "client.action.interaction_start") return socket.close(1008);
        session.started = true;
        openStream(socket);
        return;
      }
      const base = { type, origin: "client", timestamp: Date.now() / 1000 };
      const upstream = session.upstream;
      if (!upstream || upstream.bufferedAmount > 256 * 1024) return socket.close(1011);
      if (type === "client.system.pong" && Number.isFinite(event_id)) {
        upstream.send(JSON.stringify({ ...base, event_id }));
      } else if (
        type === "client.media.audio_chunk" &&
        typeof audio_base64 === "string" &&
        /^[A-Za-z0-9+/]{1,4096}={0,2}$/.test(audio_base64)
      ) {
        if (session.connected)
          upstream.send(
            JSON.stringify({ ...base, audio_base64, format: "audio/wav", sample_rate: 16000 }),
          );
      } else socket.close(1008);
    } catch {
      socket.close(1008);
    }
  },
  close(socket) {
    const { upstream, timeout, release } = socket.data;
    clearTimeout(timeout);
    release();
    if (upstream) {
      upstream.onmessage = upstream.onopen = upstream.onclose = upstream.onerror = null;
      upstream.close();
    }
  },
};

export function rehearsalRoutes(
  db: Database,
  operator: string | undefined,
  env: NodeJS.ProcessEnv,
  origin: string,
  services: {
    request?: typeof fetch;
    connect?: Connect;
    prepare?: typeof createTurnSession;
    personal?: (uid: string) => Promise<NodeJS.ProcessEnv | undefined>;
  } = {},
) {
  function prepareRoute(source?: NodeJS.ProcessEnv) {
    if (!source || source.SARVAM_REHEARSAL === "false") return;
    const config = settings.safeParse(source).data;
    const turnTools = source.SARVAM_TURN_TOOLS === "true";
    const consoleTest = (source.SARVAM_TOOL_SECRET?.trim().length ?? 0) >= 32;
    if (!config || (turnTools && !consoleTest)) return;
    const {
      SARVAM_ORG_ID: org_id,
      SARVAM_WORKSPACE_ID: workspace_id,
      SARVAM_APP_ID: app_id,
      SARVAM_APP_VERSION: version,
    } = config;
    const path = `/orgs/${org_id}/workspaces/${workspace_id}/apps/${app_id}/url`;
    return {
      config,
      turnTools,
      consoleTest,
      org_id,
      workspace_id,
      app_id,
      version,
      path,
      revision: source.BOLI_VOICE_REVISION,
    };
  }
  const routes = new Hono<{
    Variables: { userId: string; route: NonNullable<ReturnType<typeof prepareRoute>> };
  }>();
  const grants = new Map<string, Grant>();
  const tickets = new Map<string, Ticket>();
  const active = new Set<string>();
  const starts = new Map<string, number[]>();
  routes.use("*", async (c, next) => {
    const uid = c.get("userId");
    const route = prepareRoute(uid === operator ? env : await services.personal?.(uid));
    if (!route) {
      if (c.req.method === "GET" && c.req.path.replace(/\/$/, "").endsWith("/rehearsal"))
        return c.json({});
      return c.json({ error: "Agent rehearsals are unavailable." }, 403);
    }
    c.set("route", route);
    await next();
  });
  routes.get("/", (c) => {
    const { version, turnTools, consoleTest } = c.get("route");
    return c.json({ version, turnTools, consoleTest: consoleTest || undefined });
  });
  routes.on("POST", ["/sessions", "/console"], async (c) => {
    const { version, turnTools, consoleTest, org_id, workspace_id, app_id, revision } =
      c.get("route");
    const consoleOnly = c.req.path.endsWith("/console");
    const uid = c.get("userId");
    if (consoleOnly && (!consoleTest || uid !== operator))
      return c.json({ error: "Console tests are unavailable." }, 403);
    const input = start.safeParse(await c.req.json().catch(() => null));
    if (!input.success || !hasCalling(input.data.form.language))
      return c.json({ error: "Check the survey and choose a supported calling language." }, 400);
    if (input.data.version !== version)
      return c.json({ error: "The agent changed. Reopen the test panel." }, 409);
    const first = input.data.form.fields[0];
    if (
      input.data.participationFieldId &&
      ((!turnTools && !consoleOnly) ||
        first?.id !== input.data.participationFieldId ||
        !canAskParticipation(first))
    )
      return c.json({ error: "Choose an eligible first question for consent." }, 400);
    const now = Date.now();
    const recent = (starts.get(uid) ?? []).filter((time) => time > now - 60_000);
    if (active.has(uid)) return c.json({ error: "End your other rehearsal first." }, 409);
    if (recent.length >= 5) return c.json({ error: "Try again in a minute." }, 429);
    recent.push(now);
    starts.set(uid, recent);
    setTimeout(() => {
      if (starts.get(uid) === recent) starts.delete(uid);
    }, 60000).unref();
    const survey = toDraft(input.data.form);
    const { participationFieldId } = input.data;
    if (consoleOnly) {
      const runId = crypto.randomUUID();
      await (services.prepare ?? createTurnSession)(db, {
        runId,
        survey,
        mode: "practice",
        participationFieldId,
        expiresAt: new Date(now + 20 * 60_000),
      });
      return c.json({ runId });
    }
    const grant: Grant = {
      revision,
      id: crypto.randomUUID(),
      expires: now + grantTTL,
      survey,
      participationFieldId,
    };
    grants.set(uid, grant);
    const grantId = grant.id;
    setTimeout(() => {
      if (grants.get(uid)?.id === grantId) grants.delete(uid);
    }, grantTTL).unref();
    return c.json({ grant: grantId, version, org_id, workspace_id, app_id });
  });

  routes.get("/orgs/:org/workspaces/:workspace/apps/:app/url", async (c) => {
    const { config, path, version, turnTools, revision } = c.get("route");
    if (!c.req.path.endsWith(path)) return c.notFound();
    const uid = c.get("userId");
    const current = grants.get(uid);
    if (
      !current ||
      current.revision !== revision ||
      current.id !== c.req.header("X-Boli-Rehearsal") ||
      current.expires <= Date.now() ||
      active.has(uid) ||
      c.req.query("version") !== String(version) ||
      c.req.query("interaction_type") !== "call"
    )
      return c.json({ error: "Invalid session." }, 403);
    grants.delete(uid);
    const runId = crypto.randomUUID();
    const { survey, participationFieldId } = current;
    try {
      const response = await (services.request ?? fetch)(
        `${endpoint}${path}?interaction_type=call&version=${version}`,
        {
          redirect: "error",
          headers: { "X-API-Key": config.SARVAM_API_KEY },
          signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(10_000)]),
        },
      );
      if (!response.ok) throw new Error("Signing failed");
      const signed = z
        .object({ url: z.string(), reference_id: z.string().min(1) })
        .parse(await response.json());
      const target = targetURL(signed.url, crypto.randomUUID());
      if (turnTools)
        await (services.prepare ?? createTurnSession)(db, {
          runId,
          survey,
          mode: "practice",
          participationFieldId,
          expiresAt: new Date(Date.now() + (rehearsalLimit + 120) * 1000),
        });
      const ticket: Ticket = {
        revision,
        id: crypto.randomUUID(),
        expires: Date.now() + grantTTL,
        target,
        startFrame: JSON.stringify({
          type: "client.action.interaction_start",
          origin: "client",
          timestamp: Date.now() / 1000,
          initial_language_name: survey.language,
          agent_variables: {
            survey_title: survey.title,
            survey_questions: JSON.stringify(agentQuestions(survey)),
            ...(turnTools ? { boli_run_id: runId } : {}),
          },
        }),
      };
      tickets.set(uid, ticket);
      const ticketId = ticket.id;
      setTimeout(() => {
        if (tickets.get(uid)?.id === ticketId) tickets.delete(uid);
      }, grantTTL).unref();
      const url = new URL(`${rehearsalBase}/stream/${ticketId}`, origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      return c.json({ url: url.href, reference_id: ticket.id });
    } catch {
      return c.json({ error: "Could not start the configured agent." }, 502);
    }
  });

  routes.get("/stream/:id", (c) => {
    const uid = c.get("userId");
    const ticket = tickets.get(uid);
    if (
      !ticket ||
      ticket.revision !== c.get("route").revision ||
      ticket.id !== c.req.param("id") ||
      ticket.expires <= Date.now() ||
      active.has(uid) ||
      c.req.header("Origin") !== origin ||
      c.req.header("Upgrade")?.toLowerCase() !== "websocket"
    )
      return c.json({ error: "Invalid session." }, 403);
    const server = c.env as Bun.Server<Stream>;
    const data: Stream = {
      ticket,
      connect: services.connect ?? ((target) => new WebSocket(target)),
      release: () => {
        active.delete(uid);
      },
    };
    tickets.delete(uid);
    active.add(uid);
    if (!server?.upgrade?.(c.req.raw, { data })) {
      active.delete(uid);
      return c.json({ error: "Could not connect." }, 400);
    }
    return c.body(null);
  });
  return routes;
}
