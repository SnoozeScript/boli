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

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { ProposalRequest } from "../assistant";
import type { ChatTarget, Effort } from "../assistant-history";
import {
  type AssistantTask,
  assistantDefault,
  assistantModel,
  type ModelCatalog,
  modelProviders,
  modelSettings,
  type TaskModels,
  textTasks,
  voiceOptions,
} from "../model-tasks";
import {
  type assistant,
  type ChatMessage,
  compatibleAssistant,
  modelHeaders,
  tokenBase,
} from "./assistant";
import type { AssistantTurn } from "./assistant-actions";
import type { Database } from "./db";
import {
  canonicalUrl,
  ModelError,
  type ModelNetwork,
  modelNetwork,
  modelTransport,
  resolvePublic,
} from "./model-endpoint";
import { sarvamModels } from "./sarvam-models";
import { modelProfiles as profiles, user } from "./schema";

type ChatOptions = { target: ChatTarget; effort?: Effort };
const credentials = z
  .object({
    id: z.uuid().optional(),
    provider: z.enum(modelProviders),
    baseUrl: z.string().trim().min(1).max(500),
    apiKey: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .regex(/^[!-~]+$/)
      .optional(),
  })
  .transform((input) => ({ ...input, baseUrl: canonicalUrl(input.baseUrl, input.provider) }));
export const modelId = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^[!-~]+$/);
const settings = z
  .strictObject({
    active: z.uuid().nullable(),
    activeModel: modelId.optional(),
    speech: z.uuid().nullable(),
    tasks: z.partialRecord(z.enum(textTasks), z.strictObject({ id: z.uuid(), model: modelId })),
    voice: z.strictObject({
      speak: z.enum(voiceOptions.speak),
      audio: z.enum(voiceOptions.audio),
      translate: z.enum(voiceOptions.translate),
    }),
  })
  .refine(({ active, activeModel }) => !activeModel || !!active);
const name = z.string().trim().min(1).max(80);
type Profile = typeof profiles.$inferSelect;
const visible = {
  id: profiles.id,
  name: profiles.name,
  baseUrl: profiles.baseUrl,
  model: profiles.model,
  provider: profiles.provider,
  active: profiles.active,
  speech: profiles.speech,
  tasks: profiles.tasks,
};
const missing = () => new ModelError("Model not found.", 404);
const owned = (uid: string) => eq(profiles.userId, uid);
const selected = (uid: string) => and(owned(uid), eq(profiles.active, true));
const speechSelection = (uid: string) =>
  and(
    owned(uid),
    eq(profiles.speech, true),
    eq(profiles.provider, "sarvam"),
    eq(profiles.baseUrl, tokenBase),
  );
const byId = (uid: string, id: string) => and(owned(uid), eq(profiles.id, id));

type Binding = Pick<Profile, "userId" | "id" | "baseUrl" | "provider">;
// Bind a key to one user, connection and endpoint. Changing the destination
// always requires a fresh credential, even for an edit or a connection test.
function context({ userId, id, baseUrl, provider }: Binding) {
  return Buffer.from(JSON.stringify([userId, id, baseUrl, provider]));
}
function vault(secret: string) {
  const key = Buffer.from(hkdfSync("sha256", secret, "boli", "model-profiles/v1", 32));
  return {
    encrypt(profile: Binding, plain: string) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, nonce);
      cipher.setAAD(context(profile));
      return Buffer.concat([
        nonce,
        cipher.update(plain, "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64");
    },
    decrypt(profile: Profile) {
      try {
        const bytes = Buffer.from(profile.encryptedKey, "base64");
        const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
        cipher.setAAD(context(profile));
        cipher.setAuthTag(bytes.subarray(-16));
        return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString(
          "utf8",
        );
      } catch {
        throw new ModelError(
          "This key could not be opened. Edit this model and enter its API key again.",
        );
      }
    },
  };
}

function read<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success) throw new ModelError("Check the model name, ID, URL and API key.");
  return result.data;
}

const catalogRows = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      active: z.boolean().optional(),
      disabled: z.boolean().optional(),
      type: z.string().nullish().catch(undefined),
      endpoints: z.array(z.string()).nullish().catch(undefined),
      access: z.string().nullish().catch(undefined),
    }),
  ),
});

function modelCatalog(body: unknown, provider: Profile["provider"], apiKey: string): ModelCatalog {
  const models = new Set<string>();
  const provisioned = new Set<string>();
  const other = new Map<string, string>();
  for (const row of catalogRows.parse(body).data) {
    const id = row.id.trim();
    if (
      row.active === false ||
      row.disabled ||
      !modelId.safeParse(id).success ||
      (apiKey && id.includes(apiKey))
    )
      continue;
    if (provider === "sarvam") {
      const chat =
        row.endpoints?.includes("/v2/chat/completions") ?? (!row.type || row.type === "chat");
      if (!chat) {
        other.set(
          id,
          row.type === "decision"
            ? "Decisions only"
            : row.type === "embedding"
              ? "Embeddings only"
              : "No chat support",
        );
        continue;
      }
      if (row.access === "provisioned") provisioned.add(id);
    } else if (/(embedding|rerank|whisper|text-to-speech)/i.test(id)) continue;
    models.add(id);
  }
  const ids = [...models].sort();
  if (provider !== "sarvam") return { models: ids.slice(0, 1000) };
  return {
    models: ids,
    provisioned: [...provisioned].sort(),
    other: [...other].filter(([id]) => !models.has(id)).map(([id, label]) => ({ id, label })),
  };
}

export function modelConfig(
  db: Database,
  secret: string,
  ai?: ReturnType<typeof assistant>,
  network: ModelNetwork = modelNetwork,
) {
  const routes = new Hono<{ Variables: { userId: string } }>();
  const available = secret.length >= 32;
  const keys = vault(secret);
  const attempts = new Map<string, number>();
  const lastDraft = new Map<string, number>();
  async function active(uid: string, task?: AssistantTask) {
    if (!available) return;
    if (!task)
      return assistantDefault(
        await db.select(visible).from(profiles).where(selected(uid)).limit(1),
      );
    return assistantModel(
      await db.select(visible).from(profiles).where(owned(uid)).limit(20),
      task,
    );
  }
  async function directory(uid: string) {
    const models = await db
      .select(visible)
      .from(profiles)
      .where(owned(uid))
      .orderBy(asc(profiles.createdAt));
    return {
      models,
      available,
      defaultName: ai?.enabled(uid) ? ai.defaultName : undefined,
      defaultConnection: ai?.enabled(uid) ? ai.connection : undefined,
      speechDefault: !!(ai?.enabled(uid) && ai.speech),
    };
  }
  function getKey(input: z.infer<typeof credentials>, existing?: Profile) {
    if (input.id && !existing) throw missing();
    if (input.apiKey) return input.apiKey;
    if (!existing || existing.baseUrl !== input.baseUrl || existing.provider !== input.provider)
      throw new ModelError("Enter the API key for this endpoint.");
    return keys.decrypt(existing);
  }
  type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
  async function update(uid: string, change: (tx: Tx) => Promise<void>) {
    return db.transaction(async (tx) => {
      // Serialize activation, first insert and the profile limit for this account.
      const owner = await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, uid))
        .for("update");
      if (!owner.length) throw missing();
      await change(tx);
    });
  }
  function client(profile: Profile, model: string) {
    const url = canonicalUrl(profile.baseUrl, profile.provider);
    return compatibleAssistant(
      { ...profile, model },
      keys.decrypt(profile),
      modelTransport(url, network, profile.provider),
    );
  }
  async function connection(
    uid: string,
    id: string,
    explicit: boolean,
    task: AssistantTask,
    expected?: string,
    target?: ChatTarget,
  ) {
    if (!available) throw missing();
    const rows = await db.select().from(profiles).where(owned(uid));
    const profile = rows.find((row) => row.id === id);
    if (
      !profile ||
      (target &&
        (profile.baseUrl !== target.endpoint ||
          profile.provider !== target.provider ||
          profile.id !== target.profile ||
          target.model !== expected))
    )
      throw missing();
    if (explicit && target?.override) return client(profile, target.model);
    if (explicit && expected !== undefined && profile.model !== expected) throw missing();
    if (explicit) return client(profile, profile.model);
    const chosen = assistantModel(rows, task);
    if (chosen?.id !== id || (expected ?? profile.model) !== chosen.model) throw missing();
    return client(profile, chosen.model);
  }
  routes.onError((error, c) => {
    if (error instanceof ModelError) return c.json({ error: error.message }, error.status);
    // Upstream errors may contain headers, prompts, or an echoed key.
    return c.json({ error: "Could not connect. Check your endpoint and credentials." }, 502);
  });
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!c.get("userId")) return c.json({ error: "Sign in to continue." }, 401);
    if (c.req.method !== "GET" && !available)
      return c.json({ error: "Model settings are disabled." }, 503);
    await next();
  });
  routes.get("/", async (c) => c.json(await directory(c.get("userId"))));
  routes.post("/settings", async (c) => {
    const uid = c.get("userId");
    const input = settings.safeParse(await c.req.json().catch(() => null));
    if (!input.success) throw new ModelError("Check your task and model selections.");
    const { active, activeModel, speech, tasks, voice } = input.data;
    await update(uid, async (tx) => {
      const rows = await tx.select(visible).from(profiles).where(owned(uid));
      const assignments = new Map<string, TaskModels>();
      for (const row of rows) {
        const choices: TaskModels = {};
        if (row.id === active && activeModel && activeModel !== row.model)
          choices.assistant = activeModel;
        assignments.set(row.id, choices);
      }
      if (active && !assignments.has(active)) throw missing();
      if (
        speech &&
        !rows.some(
          (row) => row.id === speech && row.provider === "sarvam" && row.baseUrl === tokenBase,
        )
      )
        throw missing();
      for (const task of textTasks) {
        const choice = tasks[task];
        if (!choice) continue;
        const target = assignments.get(choice.id);
        if (!target) throw missing();
        target[task] = choice.model;
      }
      if (speech) assignments.set(speech, { ...assignments.get(speech), ...voice });
      // Release both unique flags before activating their new owners.
      await tx.update(profiles).set({ active: false, speech: false, tasks: {} }).where(owned(uid));
      for (const [id, tasks] of assignments) {
        if (id === active || id === speech || Object.keys(tasks).length)
          await tx
            .update(profiles)
            .set({ active: id === active, speech: id === speech, tasks, updatedAt: new Date() })
            .where(byId(uid, id));
      }
    });
    return c.json(await directory(uid));
  });
  routes.post("/", async (c) => {
    const uid = c.get("userId");
    const body = await c.req.json().catch(() => null);
    const input = read(credentials, body);
    const {
      model,
      name: label,
      copyId,
    } = read(z.object({ model: modelId, name, copyId: z.uuid().optional() }), body);
    if (input.id && copyId) throw new ModelError("Choose one profile to edit or copy.");
    if (input.provider !== "sarvam") await resolvePublic(input.baseUrl, network);
    await update(uid, async (tx) => {
      const rows = await tx.select().from(profiles).where(owned(uid));
      if (!input.id && rows.length >= 20) throw new ModelError("You can save up to 20 models.");
      const previous = rows.find((row) => row.id === input.id);
      const source = copyId ? rows.find((row) => row.id === copyId) : previous;
      if (copyId && !source) throw missing();
      // A tab referencing an older destination must fail closed on the next draft.
      const reuseId = previous && !input.apiKey && previous.model === model;
      const binding = {
        userId: uid,
        id: reuseId ? previous.id : crypto.randomUUID(),
        provider: input.provider,
        baseUrl: input.baseUrl,
      };
      const encryptedKey = keys.encrypt(binding, getKey(input, source));
      const speech =
        input.provider === "sarvam" &&
        (previous?.speech || !rows.some((row) => row.provider === "sarvam"));
      // Never carry survey data permissions across endpoint changes.
      const sameEndpoint =
        previous?.provider === input.provider && previous.baseUrl === input.baseUrl;
      const tasks = sameEndpoint ? { ...previous.tasks } : {};
      if (tasks.assistant === model) delete tasks.assistant;
      const values = { ...binding, model, name: label, encryptedKey, speech, tasks };
      if (input.id)
        await tx
          .update(profiles)
          .set({ ...values, updatedAt: new Date() })
          .where(byId(uid, input.id));
      else await tx.insert(profiles).values({ ...values, active: rows.length === 0 });
    });
    return c.json(await directory(uid));
  });
  for (const speech of [false, true]) {
    async function reset(tx: Tx, uid: string) {
      if (speech) {
        await tx.update(profiles).set({ speech: false }).where(speechSelection(uid));
        return;
      }
      // Clear the assistant override together with its active connection.
      const [current] = await tx
        .select({ tasks: profiles.tasks })
        .from(profiles)
        .where(selected(uid));
      if (!current) return;
      const tasks = { ...current.tasks };
      delete tasks.assistant;
      await tx.update(profiles).set({ active: false, tasks }).where(selected(uid));
    }
    routes.post(speech ? "/speech/reset" : "/reset", async (c) => {
      const uid = c.get("userId");
      await update(uid, (tx) => reset(tx, uid));
      return c.json(await directory(uid));
    });
    routes.post(speech ? "/:id/speech" : "/:id/activate", async (c) => {
      const uid = c.get("userId");
      const id = read(z.uuid(), c.req.param("id"));
      await update(uid, async (tx) => {
        await reset(tx, uid);
        const changed = await tx
          .update(profiles)
          .set(speech ? { speech: true } : { active: true })
          .where(and(byId(uid, id), speech ? eq(profiles.provider, "sarvam") : undefined))
          .returning({ id: profiles.id });
        if (!changed.length) throw missing();
      });
      return c.json(await directory(uid));
    });
  }
  routes.post("/:id/delete", async (c) => {
    const uid = c.get("userId");
    const id = read(z.uuid(), c.req.param("id"));
    await update(uid, async (tx) => {
      const deleted = await tx.delete(profiles).where(byId(uid, id)).returning({ id: profiles.id });
      if (!deleted.length) throw missing();
    });
    return c.json(await directory(uid));
  });
  for (const action of ["discover", "test"] as const) {
    routes.post(`/${action}`, async (c) => {
      const uid = c.get("userId");
      const body = await c.req.json().catch(() => null);
      const input = read(credentials, body);
      const previous = input.id
        ? (await db.select().from(profiles).where(byId(uid, input.id)))[0]
        : undefined;
      // Token Factory publishes a public catalog. Only send a key if one was supplied or saved.
      const publicList =
        action === "discover" && input.provider === "sarvam" && !input.id && !input.apiKey;
      const apiKey = publicList ? "" : getKey(input, previous);
      // Permit several rapid test/edit attempts while bounding requests per account.
      const now = Date.now();
      const next = Math.max(attempts.get(uid) ?? 0, now) + 5000;
      if (next > now + 60000) throw new ModelError("Wait a few seconds before testing again.", 429);
      attempts.set(uid, next);
      setTimeout(() => {
        if (attempts.get(uid) === next) attempts.delete(uid);
      }, 60000).unref();
      const send = modelTransport(input.baseUrl, network, input.provider);
      if (action === "test") {
        const { model } = read(z.object({ model: modelId }), body);
        await compatibleAssistant({ ...input, model }, apiKey, send).test(c.req.raw.signal);
        return c.json({ ok: true });
      }
      const response = await send(`${input.baseUrl}/models`, {
        headers: apiKey ? modelHeaders(input.provider, apiKey) : undefined,
        signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(15000)]),
      });
      return c.json(modelCatalog(await response.json(), input.provider, apiKey));
    });
  }

  return {
    routes,
    active,
    directory,
    async analysis(uid: string, task: "report" | "turn", binding: unknown) {
      const rows = available ? await db.select().from(profiles).where(owned(uid)) : [];
      const choice = modelSettings(rows).tasks[task];
      const expected = z.object({ id: z.uuid(), model: modelId }).optional().safeParse(binding);
      if (
        !expected.success ||
        expected.data?.id !== choice?.id ||
        expected.data?.model !== choice?.model
      )
        throw new ModelError("Model settings changed. Refresh the builder and try again.", 409);
      if (!choice) return;
      const profile = rows.find((row) => row.id === choice.id);
      if (!profile) throw missing();
      return client(profile, choice.model);
    },
    async hasSpeech(uid: string) {
      return (
        available &&
        !!(
          await db.select({ id: profiles.id }).from(profiles).where(speechSelection(uid)).limit(1)
        )[0]
      );
    },
    async speech(uid: string) {
      if (!available) return;
      const [profile] = await db.select().from(profiles).where(speechSelection(uid));
      if (!profile) return;
      return sarvamModels(keys.decrypt(profile), network.send, profile.tasks);
    },
    async chat(
      uid: string,
      id: string,
      messages: ChatMessage[],
      signal: AbortSignal,
      explicit = false,
      turn?: AssistantTurn,
      expected?: string,
      options?: ChatOptions,
    ) {
      return (
        await connection(
          uid,
          id,
          explicit,
          turn?.chatMode ? "chat" : "auto",
          expected,
          options?.target,
        )
      ).chat(messages, signal, turn, options?.effort);
    },
    async propose(
      uid: string,
      id: string,
      input: ProposalRequest,
      signal = new AbortController().signal,
      explicit = false,
      expected?: string,
      options?: ChatOptions,
    ) {
      const client = await connection(uid, id, explicit, "draft", expected, options?.target);
      const now = Date.now();
      if (now - (lastDraft.get(uid) ?? 0) < 10000) return null;
      lastDraft.set(uid, now);
      setTimeout(() => {
        if (lastDraft.get(uid) === now) lastDraft.delete(uid);
      }, 10000).unref();
      return client.propose(input, signal, options?.effort);
    },
  };
}
