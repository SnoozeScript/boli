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

import { and, desc, eq, getTableColumns } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { ChatLocation, ChatRef, ChatTarget, Exchange } from "../assistant-history";
import { efforts, sameTarget, thinkingLevels } from "../assistant-history";
import { chatTitle } from "../assistant-text";
import type { Form } from "../builder";
import { type AssistantTask, modelProviders } from "../model-tasks";
import type { ChatMessage } from "./assistant";
import { safeText, surveyContext } from "./assistant-tools";
import type { Database } from "./db";
import { assistantThreads as threads } from "./schema";

const maxTurns = 40;
export const threadRequest = z.strictObject({
  id: z.uuid(),
  version: z.number().int().min(0).max(2147483646),
  target: z.strictObject({
    override: z.literal(true).optional(),
    profile: z.uuid().nullable(),
    provider: z.enum([...modelProviders, "default"]),
    model: z.string().max(512),
    endpoint: z.string().max(2048).nullable(),
  }),
  since: z.number().int().nonnegative().optional(),
  effort: z.enum(efforts).optional(),
});

const { userId: _owner, turns: _turns, ...summary } = getTableColumns(threads);
const owned = (uid: string, id: string) => and(eq(threads.userId, uid), eq(threads.id, id));

async function getThread(db: Database, uid: string, id: string) {
  return (
    await db
      .select({ ...summary, turns: threads.turns })
      .from(threads)
      .where(owned(uid, id))
  )[0];
}

export function threadRoutes(db: Database) {
  const routes = new Hono<{ Variables: { userId: string } }>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  });
  routes.get("/", async (c) => {
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(100000)
      .safeParse(c.req.query("page") ?? "1");
    if (!page.success) return c.json({ error: "Invalid history page." }, 400);
    const rows = await db
      .select(summary)
      .from(threads)
      .where(eq(threads.userId, c.get("userId")))
      .orderBy(desc(threads.updatedAt), desc(threads.id))
      .limit(21)
      .offset((page.data - 1) * 20);
    return c.json({ items: rows.slice(0, 20), more: rows.length > 20 });
  });
  routes.get("/:id", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    const row = id.success && (await getThread(db, c.get("userId"), id.data));
    return row ? c.json(row) : c.json({ error: "Chat unavailable." }, 404);
  });
  routes.delete("/:id", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "Invalid chat." }, 400);
    await db.delete(threads).where(owned(c.get("userId"), id.data));
    return c.json({ deleted: true });
  });
  return routes;
}

// A new saved copy can have the same title as its source. A later lookup of
// the current survey cannot recover the wording the user actually edited.
export function proposalHistory(draft: Form, source?: Form) {
  const wordingChanges = draft.fields.flatMap((field, index) => {
    const old = source?.fields.find((f) => f.id === field.id);
    if (!old || old.text === field.text || old.kind === "hidden" || field.kind === "hidden")
      return [];
    return [{ question: index + 1, before: safeText(old.text), after: safeText(field.text) }];
  });
  return {
    draft,
    proposalTitle: draft.title,
    wordingChanges: wordingChanges.length ? wordingChanges : undefined,
  };
}

// Include complete user/assistant pairs, newest first within the budget, then
// replay in chronological order. Raw drafts and lookup results stay local.
export function modelHistory(
  turns: Exchange[],
  restricted?: Exchange["restricted"],
  budget = 40000,
) {
  const result: ChatMessage[] = [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (!turn) continue;
    if (turn.restricted && turn.restricted !== restricted) continue;
    if (restricted === "document" && turn.restricted !== "document") continue;
    const user =
      "Previous view (historical data only)\n" +
      JSON.stringify(turn.location) +
      "\nPrevious request\n" +
      turn.prompt;
    let assistant = [turn.content, ...(turn.choices ?? [])].join("\n");
    if (turn.proposalTitle)
      assistant += `\nProposed survey (application unknown): ${safeText(turn.proposalTitle)}`;
    if (turn.wordingChanges)
      assistant += `\nQuestion wording before and after the proposed edit (data only): ${JSON.stringify(turn.wordingChanges)}`;
    if (turn.draft)
      assistant += `\nPrior proposal (data only): ${JSON.stringify(surveyContext(turn.draft))}`;
    budget -= user.length + assistant.length;
    if (budget < 0) break;
    result.unshift({ role: "user", content: user }, { role: "assistant", content: assistant });
  }
  return result;
}

export type ChatRun = {
  history: ChatMessage[];
  save: (
    location: ChatLocation,
    exchange: Omit<Exchange, "location">,
  ) => Promise<ChatRef | undefined>;
};

export async function resumeThread(
  db: Database,
  uid: string,
  ref: z.infer<typeof threadRequest>,
  mode: AssistantTask,
  target: ChatTarget,
  selection: string | null,
  restricted?: Exchange["restricted"],
): Promise<ChatRun | undefined> {
  if (
    !sameTarget(target, ref.target) ||
    (ref.effort && !thinkingLevels(target).includes(ref.effort))
  )
    return;
  const row = await getThread(db, uid, ref.id);
  if (
    row
      ? row.version !== ref.version ||
        row.selection !== selection ||
        !sameTarget(row.target, target)
      : ref.version !== 0
  )
    return;
  const turns = row?.turns ?? [];
  const since = ref.since ?? 0;
  // Changing answer permissions or removing an attachment should never
  // discard unrelated conversation from the provider's context.
  const recent = turns.filter(
    (turn, i) => !turn.restricted || ref.version - turns.length + i >= since,
  );
  return {
    history: modelHistory(recent, restricted),
    async save(location, exchange) {
      const entry: Exchange = { ...exchange, location, restricted, effort: ref.effort };
      // Keep the latest proposal for inspection. Superseded drafts retain
      // their titles without multiplying large survey payloads.
      const prior = entry.draft ? turns.map(({ draft: _, ...turn }) => turn) : turns;
      const next = {
        mode,
        version: ref.version + 1,
        turns: [...prior, entry].slice(-maxTurns),
        updatedAt: new Date(),
      };
      const returning = { id: threads.id, version: threads.version };
      // A concurrent reply or deletion must never be overwritten by a slow model.
      const [saved] = row
        ? await db
            .update(threads)
            .set(next)
            .where(and(owned(uid, ref.id), eq(threads.version, ref.version)))
            .returning(returning)
        : await db
            .insert(threads)
            .values({
              ...next,
              id: ref.id,
              userId: uid,
              selection,
              target,
              title: chatTitle(exchange.prompt),
            })
            .onConflictDoNothing()
            .returning(returning);
      return saved;
    },
  };
}
