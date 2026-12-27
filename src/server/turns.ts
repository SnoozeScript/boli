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

import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { bodyLimit } from "hono/body-limit";
import type { Draft, Survey } from "../shared";
import type { Database } from "./db";
import { turnEvents, turnSessions } from "./turn-schema";
import { type ResolveSpeech, turnTranslation } from "./turn-translation";
import { advance, initialTurn, pinForm, stopping, toolInput } from "./turns-engine";
import { type TurnResult, turnResult } from "./turns-result";

export { classifyAnswers, type TurnResult } from "./turns-result";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Store = Database | Tx;
type Context = {
  participationFieldId?: string | null;
  expiresAt?: Date;
} & ({ mode: "phone"; survey: Survey } | { mode: "practice"; survey: Draft });
type Stop = (
  tx: Tx,
  runId: string,
  optOut: boolean,
  participation: "declined" | "withdrawn",
) => Promise<void>;

export async function createTurnSession(db: Store, setup: Context & { runId: string }) {
  return createTurnSessions(db, { ...setup, runIds: [setup.runId] });
}

export async function createTurnSessions(db: Store, setup: Context & { runIds: string[] }) {
  const { runIds, mode, survey } = setup;
  if (!runIds.length) return;
  const form = pinForm(survey, setup.participationFieldId);
  const expiresAt = setup.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000);
  await db.insert(turnSessions).values(
    runIds.map((runId) => ({
      runId,
      mode,
      surveyId: mode === "phone" ? survey.id : null,
      form,
      state: initialTurn(form),
      expiresAt,
    })),
  );
}

// Hold the session lock until the caller's result transaction has written the
// published row. A concurrent withdrawal must either precede it or erase it.
export async function loadTurnResult(
  db: Store,
  runId: string,
  variables?: Record<string, unknown> | null,
  interactionId?: string,
): Promise<TurnResult | undefined> {
  if ("$client" in db)
    return db.transaction((tx) => loadTurnResult(tx, runId, variables, interactionId));
  const [row] = await db
    .select()
    .from(turnSessions)
    .where(eq(turnSessions.runId, runId))
    .for("update");
  if (
    row?.mode !== "phone" ||
    (interactionId && row.interactionId && row.interactionId !== interactionId)
  )
    return;
  return turnResult(row.form, row.state, variables);
}

export function turnRoutes(db: Database, secret?: string, onStop?: Stop, speech?: ResolveSpeech) {
  const api = new Hono();
  if (!secret?.trim()) return api;
  const localize = speech && turnTranslation(speech);
  api.post(
    "/sarvam/turn",
    bearerAuth({ token: secret }),
    bodyLimit({ maxSize: 16 * 1024 }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      const input = toolInput.safeParse(await c.req.json().catch(() => null));
      if (!input.success) return c.json({ error: "Invalid survey turn." }, 400);
      const { boli_run_id: runId, interaction_id: interaction, action, revision } = input.data;
      const digest = createHmac("sha256", secret).update(JSON.stringify(input.data)).digest("hex");
      try {
        const result = await db.transaction(async (tx) => {
          const byRun = eq(turnSessions.runId, runId);
          const [row] = await tx.select().from(turnSessions).where(byRun).for("update");
          if (
            !row ||
            row.expiresAt.getTime() <= Date.now() ||
            (row.interactionId && row.interactionId !== interaction)
          )
            return;
          const { state, form, surveyId } = row;
          const prior = revision ?? 0;
          const terminal =
            state.participation === "withdrawn" || state.participation === "declined";
          if (!terminal && !stopping(action) && prior < state.revision) {
            const [event] = await tx
              .select()
              .from(turnEvents)
              .where(and(eq(turnEvents.runId, runId), eq(turnEvents.revision, prior)));
            if (event?.digest === digest) return { surveyId, decision: event.decision };
          }
          const next = advance(form, state, input.data);
          if (!row.interactionId || next.state !== state)
            await tx
              .update(turnSessions)
              .set({
                interactionId: interaction,
                state: next.state,
                updatedAt: new Date(),
              })
              .where(byRun);
          if (next.state === state) return { surveyId, decision: next.decision };
          const { participation, optOut } = next.state;
          if (participation === "declined" || participation === "withdrawn") {
            await tx.delete(turnEvents).where(eq(turnEvents.runId, runId));
            if (row.mode === "phone") await onStop?.(tx, runId, optOut, participation);
          } else {
            await tx
              .insert(turnEvents)
              .values({ runId, revision: state.revision, digest, decision: next.decision });
          }
          return { surveyId, decision: next.decision };
        });
        if (!result) return c.json({ error: "Survey session unavailable." }, 404);
        // Keep network work outside the session lock. The pinned questionnaire
        // and recorded options remain in their canonical language.
        const decision = localize
          ? await localize(result.surveyId, result.decision)
          : result.decision;
        // Sarvam's response picker binds array members by index. A single
        // JSON string also carries empty lists and options added by later questions.
        return c.json({ ...decision, next_turn: JSON.stringify(decision) });
      } catch {
        return c.json({ error: "Survey temporarily unavailable." }, 503);
      }
    },
  );
  return api;
}
