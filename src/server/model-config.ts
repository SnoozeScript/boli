import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { ProposalRequest } from "../assistant";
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

const credentials = z
  .object({
    id: z.uuid().optional(),
    provider: z.enum(["sarvam", "custom"]),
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
const modelId = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^[!-~]+$/);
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
  const active = async (uid: string) =>
    available
      ? (await db.select(visible).from(profiles).where(selected(uid)).limit(1))[0]
      : undefined;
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
  async function connection(uid: string, id: string, explicit = false) {
    if (!available) throw missing();
    const [profile] = await db.select().from(profiles).where(byId(uid, id));
    if (!profile || (!profile.active && !explicit)) throw missing();
    const url = canonicalUrl(profile.baseUrl, profile.provider);
    return compatibleAssistant(profile, keys.decrypt(profile), modelTransport(url, network));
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
    if (input.baseUrl !== tokenBase) await resolvePublic(input.baseUrl, network);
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
      const values = { ...binding, model, name: label, encryptedKey, speech };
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
    const flag = (enabled: boolean) => (speech ? { speech: enabled } : { active: enabled });
    const chosen = speech ? speechSelection : selected;
    routes.post(speech ? "/speech/reset" : "/reset", async (c) => {
      const uid = c.get("userId");
      await update(uid, async (tx) => {
        await tx.update(profiles).set(flag(false)).where(chosen(uid));
      });
      return c.json(await directory(uid));
    });
    routes.post(speech ? "/:id/speech" : "/:id/activate", async (c) => {
      const uid = c.get("userId");
      const id = read(z.uuid(), c.req.param("id"));
      await update(uid, async (tx) => {
        await tx.update(profiles).set(flag(false)).where(chosen(uid));
        const changed = await tx
          .update(profiles)
          .set(flag(true))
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
      const apiKey = getKey(input, previous);
      // Permit several rapid test/edit attempts while bounding requests per account.
      const now = Date.now();
      const next = Math.max(attempts.get(uid) ?? 0, now) + 5000;
      if (next > now + 60000) throw new ModelError("Wait a few seconds before testing again.", 429);
      attempts.set(uid, next);
      setTimeout(() => {
        if (attempts.get(uid) === next) attempts.delete(uid);
      }, 60000).unref();
      const send = modelTransport(input.baseUrl, network);
      if (action === "test") {
        const { model } = read(z.object({ model: modelId }), body);
        await compatibleAssistant({ ...input, model }, apiKey, send).test(c.req.raw.signal);
        return c.json({ ok: true });
      }
      const response = await send(`${input.baseUrl}/models`, {
        headers: modelHeaders(input.provider, apiKey),
        signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(15000)]),
      });
      const data = z
        .object({
          data: z.array(
            z.object({
              id: z.string(),
              active: z.boolean().optional(),
              disabled: z.boolean().optional(),
            }),
          ),
        })
        .parse(await response.json()).data;
      const models = data
        .filter(
          (row) =>
            row.active !== false &&
            !row.disabled &&
            modelId.safeParse(row.id).success &&
            !row.id.includes(apiKey) &&
            !/(embedding|rerank|whisper|text-to-speech)/i.test(row.id),
        )
        .map((row) => row.id);
      return c.json({ models: Array.from(new Set(models)).sort().slice(0, 1000) });
    });
  }

  return {
    routes,
    active,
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
      return sarvamModels(keys.decrypt(profile), network.send);
    },
    async chat(
      uid: string,
      id: string,
      messages: ChatMessage[],
      signal: AbortSignal,
      explicit = false,
      turn?: AssistantTurn,
    ) {
      return (await connection(uid, id, explicit)).chat(messages, signal, turn);
    },
    async propose(
      uid: string,
      id: string,
      input: ProposalRequest,
      signal = new AbortController().signal,
      explicit = false,
    ) {
      const client = await connection(uid, id, explicit);
      const now = Date.now();
      if (now - (lastDraft.get(uid) ?? 0) < 10000) return null;
      lastDraft.set(uid, now);
      setTimeout(() => {
        if (lastDraft.get(uid) === now) lastDraft.delete(uid);
      }, 10000).unref();
      return client.propose(input, signal);
    },
  };
}
