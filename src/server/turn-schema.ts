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

import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { Form } from "../builder";
import type { TurnDecision, TurnState } from "./turns-engine";

// A random run belongs to one invitation or one isolated SDK rehearsal.
// Pin the validated form here so a question number cannot change during a call.
export const turnSessions = pgTable(
  "turn_sessions",
  {
    runId: uuid("run_id").primaryKey(),
    surveyId: uuid("survey_id"),
    mode: text("mode", { enum: ["phone", "practice"] }).notNull(),
    interactionId: text("interaction_id"),
    form: jsonb("form").$type<Form>().notNull(),
    state: jsonb("state").$type<TurnState>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("turn_sessions_expiry").on(table.expiresAt)],
);

// Never retain transcripts or raw request bodies in the idempotency log.
export const turnEvents = pgTable(
  "turn_events",
  {
    runId: uuid("run_id")
      .notNull()
      .references(() => turnSessions.runId, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    digest: text("request_digest").notNull(),
    decision: jsonb("decision").$type<TurnDecision>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.runId, table.revision] })],
);
