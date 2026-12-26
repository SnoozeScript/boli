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
