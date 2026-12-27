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
import { formSchema, privateField } from "../builder";
import { hasVoice, languages } from "../shared";
import { translationInput, turnInput } from "../voice-survey";
import type { assistant } from "./assistant";
import type { modelConfig } from "./model-config";
import { ModelError } from "./model-endpoint";
import { modelResponse } from "./model-response";
import { ProUnavailable, type sarvamModels, TranslationLimit } from "./sarvam-models";

const prompt = z.object({
  pro: z.boolean().default(false),
  language: z.enum(languages),
  text: z.string().trim().min(1).max(2400),
});
const formats = new Map([
  ["audio/webm", "webm"],
  ["audio/ogg", "ogg"],
  ["audio/mp4", "m4a"],
]);

// Leave room to retry a few failed targets after translating a full survey.
const translationLimit = languages.length - 1 + 4;

// Mounted behind the workspace session and Origin checks. No demo data goes into calls.
type Speech = ReturnType<typeof sarvamModels>;
export function demoRoutes(
  ai: ReturnType<typeof assistant>,
  resolve?: (userId: string) => Promise<Speech | undefined>,
  analysis?: ReturnType<typeof modelConfig>["analysis"],
) {
  const demo = new Hono<{ Variables: { userId: string; speech: Partial<Speech> } }>();
  const requests = new Map<string, number[]>();
  const translationCooldown = new Map<string, number>();
  demo.use("*", async (c, next) => {
    const id = c.get("userId");
    const task = c.req.path.split("/").at(-1);
    try {
      const selected =
        analysis && (task === "report" || task === "turn")
          ? await analysis(
              id,
              task,
              (await c.req.json<{ selection?: unknown }>().catch(() => null))?.selection,
            )
          : undefined;
      const speech = selected ?? (await resolve?.(id)) ?? (ai?.enabled(id) ? ai.speech : undefined);
      if (!speech) return c.json({ error: "This tool is disabled for this account." }, 403);
      c.set("speech", speech);
    } catch (error) {
      if (error instanceof ModelError) return c.json({ error: error.message }, error.status);
      return c.json({ error: "Could not load model settings." }, 502);
    }
    const now = Date.now();
    const translating = task === "translate";
    const key = `${translating ? "translate" : "demo"}:${id}`;
    const recent = (requests.get(key) ?? []).filter((t) => t > now - 60000);
    if (recent.length >= (translating ? translationLimit : 30))
      return c.json(
        {
          error: translating
            ? "Translation limit reached. Try again in a minute."
            : "Demo limit reached. Try again in a minute.",
        },
        429,
      );
    requests.set(key, [...recent, now]);
    await next();
  });
  const lastHeavy = new Map<string, number>();
  demo.use("*", async (c, next) => {
    if (c.req.path.endsWith("/report")) {
      const id = c.get("userId") + c.req.path;
      const now = Date.now();
      if (now - (lastHeavy.get(id) ?? 0) < 15000)
        return c.json({ error: "Wait 15 seconds before trying again." }, 429);
      lastHeavy.set(id, now);
    }
    await next();
  });
  demo.post("/translate", async (c) => {
    const { translate } = c.get("speech");
    if (!translate)
      return c.json({ error: "Add a Sarvam model to enable voice and translation." }, 403);
    const input = translationInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      return c.json({ error: "Choose a different language for a complete survey." }, 400);
    const key = `${c.get("userId")}:${input.data.target}`;
    if ((translationCooldown.get(key) ?? 0) > Date.now())
      return c.json({ error: "Wait 15 seconds before trying again." }, 429);
    // Block duplicates throughout a slow translation. Only successful copies need a cooldown.
    return modelResponse(c, async (signal, report) => {
      translationCooldown.set(key, Infinity);
      try {
        const form = await translate(
          input.data.form,
          input.data.target,
          signal,
          report && ((progress) => report({ progress })),
        );
        signal.throwIfAborted();
        translationCooldown.set(key, Date.now() + 15000);
        return Response.json(form);
      } catch (error) {
        translationCooldown.delete(key);
        if (error instanceof TranslationLimit)
          return Response.json(
            { error: "Translation limit reached. Try again in a minute." },
            { status: 429 },
          );
        return Response.json(
          {
            error:
              error instanceof z.ZodError
                ? "The translation could not be validated. Your survey is unchanged."
                : "Could not translate this version.",
          },
          { status: 502 },
        );
      }
    });
  });
  demo.post("/turn", async (c) => {
    const speech = c.get("speech");
    if (!speech.turn) return c.notFound();
    const input = turnInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Invalid question or transcript." }, 400);
    try {
      return c.json(await speech.turn(input.data, c.req.raw.signal));
    } catch {
      return c.json({ error: "Review the transcript or enter an answer." }, 502);
    }
  });
  demo.post("/report", async (c) => {
    const speech = c.get("speech");
    if (!speech.report) return c.notFound();
    const input = z
      .object({
        form: formSchema,
        outputLanguage: z.enum(languages).default("English"),
        rows: z
          .array(z.array(z.string().trim().max(2000).nullable()).max(10))
          .min(1)
          .max(10),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Invalid response data." }, 400);
    const { form, rows } = input.data;
    if (rows.some((r) => r.length !== form.fields.length))
      return c.json({ error: "Answers and questions do not match." }, 400);
    const safe = rows.map((row) =>
      row.map((v, i) =>
        !form.fields[i] || privateField(form.fields[i]) ? null : v?.slice(0, 400) || null,
      ),
    );
    if (!safe.some((row) => row.some(Boolean)))
      return c.json({ error: "No analyzable answers." }, 400);
    try {
      return c.json(await speech.report(form, safe, c.req.raw.signal, input.data.outputLanguage));
    } catch {
      return c.json({ error: "Could not generate a report aligned with these responses." }, 502);
    }
  });
  demo.post("/speak", async (c) => {
    const speech = c.get("speech");
    if (!speech.speak) return c.notFound();
    const input = prompt.safeParse(await c.req.json().catch(() => null));
    if (
      !input.success ||
      !hasVoice(input.data.language) ||
      (input.data.pro && input.data.text.length > 500)
    )
      return c.json({ error: "Unsupported language or question." }, 400);
    try {
      const clip = await speech.speak(
        input.data.language,
        input.data.text,
        c.req.raw.signal,
        input.data.pro,
      );
      const headers = new Headers({
        "Content-Type": "audio/mpeg",
        "X-Voice-Warnings": String(clip.warnings),
      });
      if (clip.requestId && /^[a-zA-Z0-9_-]{1,150}$/.test(clip.requestId))
        headers.set("X-Voice-Request", clip.requestId);
      return new Response(clip.bytes, { headers });
    } catch (e) {
      if (e instanceof ProUnavailable)
        return c.json(
          {
            error:
              "Bulbul v4 Pro requires limited access. Ask Sarvam to enable it for your account.",
          },
          422,
        );
      return c.json({ error: "Question audio is unavailable. You can still answer below." }, 502);
    }
  });
  demo.post("/transcribe/:language", async (c) => {
    const speech = c.get("speech");
    if (!speech.transcribe) return c.notFound();
    const language = z.enum(languages).safeParse(c.req.param("language"));
    const mime = c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    const extension = formats.get(mime);
    if (!language.success || !extension)
      return c.json({ error: "Unsupported language or recording format." }, 400);
    const audio = await c.req.blob();
    if (!audio.size || audio.size > 1024 * 1024)
      return c.json({ error: "Try a shorter recording." }, 400);
    try {
      const result = await speech.transcribe(audio, extension, c.req.raw.signal);
      if (!result.transcript)
        return c.json({ error: "No speech detected. Try again or type your answer." }, 422);
      return c.json(result);
    } catch {
      return c.json({ error: "Transcription is unavailable. Try again or type your answer." }, 502);
    }
  });
  return demo;
}
