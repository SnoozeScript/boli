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

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { ChatTarget, Exchange } from "../assistant-history";
import type { Field, Form } from "../builder";
import type { AssistantTask, ModelProvider, TaskModels } from "../model-tasks";
import { languages } from "../shared";

export * from "./dispatch-schema";
export * from "./turn-schema";

export const language = pgEnum("survey_language", languages);
export const mode = pgEnum("call_mode", ["practice", "phone"]);
export const status = pgEnum("call_status", [
  "pending",
  "submitted",
  "unknown",
  "connected",
  "no_answer",
  "busy",
  "failed",
]);
const created = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updated = () => timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();
const expires = () => timestamp("expires_at", { withTimezone: true }).notNull();
export const user = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: created(),
  updatedAt: updated(),
});
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
export const session = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    token: text("token").unique().notNull(),
    expiresAt: expires(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("session_user").on(t.userId)],
);
export const account = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("account_user").on(t.userId)],
);
export const verification = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: expires(),
  createdAt: created(),
  updatedAt: updated(),
});

export const surveysTable = pgTable(
  "surveys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").references(() => user.id),
    title: text("title").notNull(),
    language: language("language").notNull(),
    fields: jsonb("fields").$type<Field[]>(),
    translations: jsonb("translations").$type<Form[]>().notNull().default([]),
    questions: text("questions").array().notNull(),
    createdAt: created(),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [check("question_count", sql`cardinality(${table.questions}) between 1 and 10`)],
);

export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey(),
  agentVersion: integer("agent_version"),
  signed: boolean("signed").notNull().default(false),
  surveyLanguage: language("survey_language"),
  surveyId: uuid("survey_id")
    .notNull()
    .references(() => surveysTable.id),
  name: text("name").notNull(),
  providerId: text("provider_id").unique(),
  cohortId: text("cohort_id"),
  callbackHash: text("callback_hash").notNull().unique(),
  status: text("status").notNull(),
  recipients: integer("recipients").notNull(),
  start: timestamp("starts_at", { withTimezone: true }).notNull(),
  end: timestamp("ends_at", { withTimezone: true }).notNull(),
  createdAt: created(),
});

export const calls = pgTable(
  "calls",
  {
    id: uuid("id").primaryKey(),
    surveyLanguage: language("survey_language"),
    surveyId: uuid("survey_id")
      .notNull()
      .references(() => surveysTable.id),
    campaignId: uuid("campaign_id").references(() => campaigns.id),
    mode: mode("mode").notNull(),
    status: status("status").notNull(),
    attemptId: text("attempt_id").unique(),
    runId: uuid("run_id"),
    agentVersion: integer("agent_version"),
    interactionId: text("interaction_id"),
    mediaNextAt: timestamp("media_next_at", { withTimezone: true }),
    mediaComplete: boolean("media_complete").notNull().default(false),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    mediaError: text("media_error"),
    completion: text("completion"),
    quality: text("quality"),
    participation: text("participation"),
    spokenLanguage: text("spoken_language"),
    durationSeconds: integer("duration_seconds"),
    userSpeech: boolean("user_speech"),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
    callbackHash: text("callback_hash").unique(),
    answers: text("answers").array().$type<(string | null)[]>(),
    createdAt: created(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("calls_media_queue")
      .on(table.mediaNextAt, table.createdAt)
      .where(sql`${table.mediaComplete} = false and ${table.interactionId} is not null`),
    index("calls_by_survey").on(table.surveyId, table.createdAt.desc()),
    index("calls_by_campaign").on(table.campaignId),
    index("calls_by_invitation").on(table.runId),
    uniqueIndex("one_response_per_run")
      .on(table.runId)
      .where(sql`${table.quality} in ('partial','complete')`),
  ],
);

// A receipt and its effect on a call commit together. Raw provider payloads can contain
// phone numbers, recordings, transcripts and secrets. Never persist them in the inbox.
export const resultsInbox = pgTable(
  "results_inbox",
  {
    fingerprint: text("fingerprint").primaryKey(),
    source: text("source").notNull(),
    attemptId: text("attempt_id").notNull(),
    campaignId: uuid("campaign_id"),
    cohortId: text("cohort_id"),
    disposition: text("disposition").notNull(),
    receivedAt: created(),
  },
  (t) => [index("result_by_attempt").on(t.attemptId), index("result_by_receipt").on(t.receivedAt)],
);

export const syncState = pgTable("sync_state", {
  scope: text("scope").primaryKey(),
  cursor: timestamp("cursor", { withTimezone: true }),
  rescan: timestamp("rescan", { withTimezone: true }),
  lease: uuid("lease"),
  nextAt: timestamp("next_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: text("last_error"),
  updatedAt: updated(),
});

// One private outbound route per account. Only the owner and revision are searchable.
export const voiceProfiles = pgTable("voice_profiles", {
  userId: userId().primaryKey(),
  revision: uuid("revision").notNull().defaultRandom(),
  encryptedConfig: text("encrypted_config").notNull(),
  updatedAt: updated(),
});

export const modelProfiles = pgTable(
  "model_profiles",
  {
    id: uuid("id").primaryKey(),
    userId: userId(),
    name: text("name").notNull(),
    provider: text("provider").$type<ModelProvider>().notNull(),
    baseUrl: text("base_url").notNull(),
    model: text("model").notNull(),
    encryptedKey: text("encrypted_key").notNull(),
    active: boolean("active").notNull().default(false),
    speech: boolean("speech").notNull().default(false),
    tasks: jsonb("tasks").$type<TaskModels>().notNull().default({}),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index("model_profiles_user").on(t.userId),
    uniqueIndex("model_profiles_active").on(t.userId).where(sql`${t.active}`),
    uniqueIndex("model_profiles_speech").on(t.userId).where(sql`${t.speech}`),
    check("speech_requires_sarvam", sql`NOT ${t.speech} OR ${t.provider} = 'sarvam'`),
  ],
);

export const assistantThreads = pgTable(
  "assistant_threads",
  {
    id: uuid("id").primaryKey(),
    userId: userId(),
    title: text("title").notNull(),
    version: integer("version").notNull(),
    mode: text("mode").$type<AssistantTask>().notNull(),
    selection: uuid("selection"),
    target: jsonb("target").$type<ChatTarget>().notNull(),
    turns: jsonb("turns").$type<Exchange[]>().notNull(),
    updatedAt: updated(),
  },
  (t) => [index("assistant_threads_owner_updated").on(t.userId, t.updatedAt)],
);

// Automatically imported copies. Keep large/private media out of response list queries.
export const callMedia = pgTable("call_media", {
  callId: uuid("call_id")
    .primaryKey()
    .references(() => calls.id, { onDelete: "cascade" }),
  details: text("details").notNull(),
  capturedCount: integer("captured_count"),
  audio: text("audio").notNull(),
  createdAt: created(),
});
