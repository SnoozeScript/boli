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
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { blank, type Field } from "../src/builder";
import { assistantContext } from "../src/server/assistant-context";
import { surveyContext, workspaceTools } from "../src/server/assistant-tools";
import { type Database, database, migrate } from "../src/server/db";
import { responseRoutes } from "../src/server/responses";
import {
  calls,
  campaigns,
  modelProfiles,
  surveysTable as surveys,
  user,
} from "../src/server/schema";
import { responseFilters } from "../src/shared";

const context = { toolCallId: "unit", messages: [], context: {} };
test("read tools reject unsafe filters and never pass database errors into model context", async () => {
  const db = {
    select() {
      throw new Error("private query parameters");
    },
  } as unknown as Database;
  const tools = workspaceTools(db, "one", { includeAnswers: false });
  expect(await tools.listSurveys.execute({ page: 0 }, context)).toEqual({
    error: "Invalid filters.",
  });
  expect(await tools.readSurvey.execute({ surveyId: "invalid" }, context)).toEqual({
    error: "Invalid filters.",
  });
  expect(await tools.listSurveys.execute({ ownerId: "two" } as { page?: number }, context)).toEqual(
    { error: "Invalid filters." },
  );
  expect(await tools.listCalls.execute({}, context)).toEqual({
    error: "Workspace data is temporarily unavailable.",
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "assistant reads only owned data, paginates and keeps contacts and credentials out of tool results",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const uid = crypto.randomUUID();
    const other = crypto.randomUUID();
    const own = crypto.randomUUID();
    const legacy = crypto.randomUUID();
    const foreign = crypto.randomUUID();
    const all = [own, legacy, foreign, ...Array.from({ length: 7 }, () => crypto.randomUUID())];
    const identities = [uid, other];
    const fields: Field[] = [
      {
        ...blank("Was there a delay?", "delay"),
        kind: "yesno",
        routes: [
          { to: "reason", match: "all", rules: [{ source: "delay", op: "equals", value: "Yes" }] },
        ],
      },
      { ...blank("Minutes waited", "minutes"), kind: "integer" },
      {
        ...blank("What happened?", "reason"),
        rules: [{ source: "delay", op: "equals", value: "Yes" }],
      },
      { ...blank("Where can we call?", "contact"), kind: "phone" },
      { ...blank("Where to send results?", "mail"), kind: "email" },
      { ...blank("Internal", "meta"), kind: "hidden", defaultValue: "not-public" },
      {
        ...blank("Follow-up", "follow"),
        rules: [{ source: "contact", op: "equals", value: "private-comparison" }],
      },
    ];
    const createdAt = new Date();
    const campaign = crypto.randomUUID();
    try {
      await migrate(db);
      await db
        .insert(user)
        .values(identities.map((id) => ({ id, email: `${id}@example.com`, name: "Tester" })));
      await db.insert(surveys).values(
        all.map((id, i) => ({
          id,
          ownerId: id === foreign ? other : uid,
          title: id === own ? "Water 100%" : id === foreign ? "Foreign survey" : `Older ${i}`,
          language: id === legacy ? ("Hindi" as const) : ("English" as const),
          questions: id === own ? fields.map((f) => f.text) : ["Any comments?"],
          fields: id === own ? fields : null,
          createdAt: new Date(createdAt.getTime() - i * 1000),
        })),
      );
      await db.insert(modelProfiles).values(
        identities.map((id) => ({
          id: crypto.randomUUID(),
          userId: id,
          provider: "custom" as const,
          model: "ignored",
          name: "profile-private",
          baseUrl: "https://private.example.com",
          encryptedKey: "never-return",
          active: true,
        })),
      );
      await db.insert(campaigns).values(
        [own, foreign].map((id) => ({
          id: id === own ? campaign : crypto.randomUUID(),
          surveyId: id,
          name: id === own ? "Reminder 9876543210" : "Foreign campaign",
          providerId: `provider-${id}`,
          cohortId: "cohort-private",
          callbackHash: `digest-${id}`,
          status: "pending",
          recipients: 3,
          start: createdAt,
          end: new Date(createdAt.getTime() + 300000),
        })),
      );
      const activity = () => ({
        id: crypto.randomUUID(),
        surveyId: own,
        mode: "phone" as const,
        status: "connected" as const,
      });
      await db.insert(calls).values([
        {
          ...activity(),
          campaignId: campaign,
          attemptId: `attempt-${uid}`,
          callbackHash: `hook-${uid}`,
          answers: [
            "Yes",
            "10",
            "Supply delayed. Call +91 90000 11111 or me@example.com",
            "private-contact",
            "private-mail",
            "not-public",
            null,
          ],
          createdAt,
        },
        { ...activity(), answers: ["No", "20", null, null, null, null, null] },
        { ...activity(), answers: [null, null, null, null, null, "automatic-only", null] },
        { ...activity(), status: "failed", answers: ["Yes", "800"] },
        { ...activity(), mode: "practice", answers: ["Yes", "80", "Test text"] },
        { ...activity(), surveyId: foreign, answers: ["Foreign answer"] },
      ]);
      const tools = workspaceTools(db, uid, { includeAnswers: false });
      const input = {
        current: { title: "New unsaved title", language: "English" as const, fields },
        messages: [{ role: "user" as const, content: "How many answers?" }],
      };
      const builder = {
        page: "Builder",
        surveyId: own,
        layout: "flow",
        inspector: "logic",
        selectedQuestionId: "delay",
      } as const;
      const open = await assistantContext(db, uid, { ...input, view: builder }, "Builder");
      const snapshot = JSON.stringify(open?.messages);
      expect(snapshot).toContain("New unsaved title");
      expect(snapshot).toContain("Water 100%");
      expect(open?.messages[0]?.content).toContain('"unsavedChanges":true');
      expect(snapshot).not.toContain("not-public");
      expect(
        await assistantContext(db, other, { ...input, view: builder }, "Builder"),
      ).toBeUndefined();
      const responses = {
        page: "Responses",
        campaignId: campaign,
        mode: "phone",
        pageNumber: 1,
      } as const;
      const filtered = await assistantContext(db, uid, { ...input, view: responses }, "Responses");
      expect(filtered?.scope.surveyId).toBe(own);
      expect(JSON.stringify(filtered?.messages)).not.toContain("9876543210");
      expect(
        await assistantContext(db, other, { ...input, view: responses }, "Responses"),
      ).toBeUndefined();
      const scoped = workspaceTools(db, uid, { includeAnswers: false }, filtered?.scope);
      expect(await scoped.responseSummary.execute({}, context)).toMatchObject({ total: 1 });
      expect(await scoped.responseSummary.execute({ allCampaigns: true }, context)).toMatchObject({
        total: 2,
      });
      expect(await scoped.listResponses.execute({}, context)).toMatchObject({
        items: [{ surveyId: own }],
      });
      const tests = workspaceTools(
        db,
        uid,
        { includeAnswers: false },
        { surveyId: own, mode: "practice" },
      );
      expect(await tests.responseSummary.execute({}, context)).toMatchObject({
        total: 1,
        mode: "practice",
      });
      const withAnswers = workspaceTools(db, uid, { includeAnswers: true });
      const outputs: unknown[] = [];
      const inspect = async (result: unknown) => {
        const value = await result;
        outputs.push(value);
        return expect(value);
      };
      (await inspect(tools.workspaceSummary.execute({}, context))).toMatchObject({
        surveys: 9,
        phoneCalls: 4,
        responses: 2,
        testResponses: 1,
        campaigns: 1,
        savedModels: 1,
        callOutcomes: { connected: 3, failed: 1 },
      });
      (await inspect(tools.listSurveys.execute({}, context))).toMatchObject({
        page: 1,
        nextPage: 2,
      });
      (await inspect(tools.listSurveys.execute({ page: 2 }, context))).toMatchObject({
        page: 2,
        nextPage: null,
        items: [{ title: "Older 9" }],
      });
      (await inspect(tools.listSurveys.execute({ search: "%" }, context))).toMatchObject({
        items: [{ surveyId: own }],
      });
      (await inspect(tools.listSurveys.execute({ search: "hiNdi" }, context))).toMatchObject({
        items: [{ surveyId: legacy }],
      });
      (await inspect(tools.readSurvey.execute({ surveyId: legacy }, context))).toMatchObject({
        questions: [{ id: "q1", kind: "text" }],
      });
      const detail = await tools.readSurvey.execute({ surveyId: own }, context);
      outputs.push(detail);
      expect(detail).toMatchObject({
        questions: expect.arrayContaining([
          expect.objectContaining({
            id: "delay",
            routes: [expect.objectContaining({ to: "reason" })],
          }),
          expect.objectContaining({
            id: "reason",
            rules: [expect.objectContaining({ source: "delay", value: "Yes" })],
          }),
        ]),
      });
      (await inspect(tools.listCalls.execute({}, context))).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({ status: "failed", hasResponse: false }),
        ]),
      });
      (await inspect(tools.listCampaigns.execute({}, context))).toMatchObject({
        items: [{ recipients: 3, status: "pending", attempts: 1, responses: 1 }],
      });
      (await inspect(tools.listResponses.execute({}, context))).toMatchObject({
        includeAnswers: false,
        items: [{ surveyId: own }, { surveyId: own }],
      });
      (await inspect(tools.responseSummary.execute({ surveyId: own }, context))).toMatchObject({
        total: 2,
        questions: expect.arrayContaining([
          expect.objectContaining({
            kind: "yesno",
            choices: [
              { label: "Yes", count: 1 },
              { label: "No", count: 1 },
            ],
          }),
          expect.objectContaining({ kind: "integer", average: 15, numericCount: 2 }),
          expect.objectContaining({ kind: "phone", redacted: true }),
        ]),
      });
      (
        await inspect(tools.responseSummary.execute({ surveyId: own, mode: "practice" }, context))
      ).toMatchObject({ total: 1 });
      expect(JSON.stringify(outputs)).not.toContain("Supply delayed.");
      expect(JSON.stringify(outputs)).not.toContain('"answers":');
      const answers = await withAnswers.listResponses.execute({ surveyId: own }, context);
      outputs.push(answers);
      expect(JSON.stringify(answers)).toContain("Supply delayed.");
      expect(JSON.stringify(answers)).not.toContain("Test text");
      (
        await inspect(withAnswers.listResponses.execute({ mode: "practice" }, context))
      ).toMatchObject({
        mode: "practice",
        items: [{ answers: expect.arrayContaining(["Test text"]) }],
      });
      for (const lookup of [tools.readSurvey, tools.responseSummary]) {
        (await inspect(lookup.execute({ surveyId: foreign }, context))).toEqual({
          error: "Survey not found.",
        });
      }
      for (const lookup of [tools.listCalls, tools.listCampaigns, withAnswers.listResponses]) {
        (await inspect(lookup.execute({ surveyId: foreign }, context))).toMatchObject({
          items: [],
        });
      }
      for (const secret of [
        ...identities,
        foreign,
        campaign,
        "Foreign",
        "attempt-",
        "hook-",
        "digest-",
        "provider-",
        "cohort-private",
        "9876543210",
        "90000 11111",
        "me@example.com",
        "private-mail",
        "private-contact",
        "private-comparison",
        "automatic-only",
        "not-public",
        "profile-private",
        "never-return",
        "private.example.com",
      ]) {
        expect(JSON.stringify(outputs)).not.toContain(secret);
      }

      const second = crypto.randomUUID();
      await db.insert(campaigns).values({
        id: second,
        surveyId: own,
        name: "Another campaign",
        providerId: second,
        cohortId: second,
        callbackHash: second,
        status: "pending",
        recipients: 1,
        start: createdAt,
        end: new Date(createdAt.getTime() + 300000),
      });
      await db.insert(calls).values([
        {
          ...activity(),
          campaignId: campaign,
          status: "failed",
          createdAt: new Date(createdAt.getTime() + 1000),
        },
        {
          ...activity(),
          campaignId: second,
          status: "failed",
          createdAt: new Date(createdAt.getTime() + 2000),
        },
      ]);
      const attempts = (await scoped.listCalls.execute({}, context)) as {
        items: { status: string }[];
      };
      expect(attempts.items.map((item) => item.status)).toEqual(["failed", "connected"]);
      const across = (await scoped.listCalls.execute({ allCampaigns: true }, context)) as {
        items: unknown[];
      };
      expect(across.items).toHaveLength(6);

      // Distinct timestamps identify each row without sending call IDs to the model.
      await db.insert(calls).values(
        Array.from({ length: 120 }, (_, i) => ({
          ...activity(),
          campaignId: campaign,
          createdAt: new Date(createdAt.getTime() + 3000 + i * 1000),
          quality: i % 4 === 0 ? "review" : i % 4 === 1 ? null : "complete",
          answers: i % 4 === 1 ? [] : ["Yes"],
          confirmedAt: i % 4 === 2 ? createdAt : null,
        })),
      );
      const app = new Hono<{ Variables: { userId: string } }>();
      app.use("*", async (c, next) => {
        c.set("userId", uid);
        await next();
      });
      app.route("/", responseRoutes(db));
      for (const filter of [undefined, ...responseFilters]) {
        const params = new URLSearchParams({ campaign, allCalls: "1", page: "2" });
        if (filter) params.set("filter", filter);
        const table = await app.request(`/responses?${params}`);
        expect(table.status).toBe(200);
        type Row = { createdAt: string; answers?: unknown };
        const expected = (await table.json()) as { items: Row[] };
        expect(expected.items.length).toBeGreaterThan(0);
        const view = { ...responses, filter, pageNumber: 2 };
        const resolved = await assistantContext(db, uid, { ...input, view }, "Responses");
        expect(resolved?.scope.responses).toEqual({ filter, page: 2 });
        for (const includeAnswers of [true, false]) {
          const reader = workspaceTools(db, uid, { includeAnswers }, resolved?.scope);
          const result = await reader.listResponses.execute({}, context);
          const rows = JSON.parse(JSON.stringify(result)) as { items: Row[]; page: number };
          expect(rows.page).toBe(2);
          expect(rows.items.map((r) => r.createdAt)).toEqual(
            expected.items.map((r) => r.createdAt),
          );
          if (!includeAnswers || filter === "review" || filter === "unanswered")
            expect(rows.items.some((row) => "answers" in row)).toBe(false);
          else if (filter) expect(rows.items.every((row) => row.answers)).toBe(true);
        }
      }
      await db
        .update(surveys)
        .set({ deletedAt: createdAt.toISOString() })
        .where(eq(surveys.id, legacy));
      await db.insert(calls).values({
        ...activity(),
        surveyId: legacy,
        answers: ["Archived answer"],
        createdAt: new Date(createdAt.getTime() + 200000),
      });
      const visible = workspaceTools(
        db,
        uid,
        { includeAnswers: true },
        { mode: "phone", responses: { page: 1 } },
      );
      const mixed = (await visible.listResponses.execute({}, context)) as { items: unknown[] };
      expect(mixed.items).toHaveLength(25);
      expect(mixed.items[0]).toEqual({ unavailable: "Survey in Trash" });
      expect(JSON.stringify(mixed)).not.toContain("Archived answer");
    } finally {
      await db.delete(calls).where(inArray(calls.surveyId, all));
      await db.delete(campaigns).where(inArray(campaigns.surveyId, all));
      await db.delete(surveys).where(inArray(surveys.id, all));
      await db.delete(user).where(inArray(user.id, identities));
      await db.$client.close();
    }
  },
);

test("the current survey shares question structure without hidden values or contact details", () => {
  const fields: Field[] = [
    { ...blank("Tracking", "tracking"), kind: "hidden", defaultValue: "internal constant" },
    { ...blank("Your email", "email"), kind: "email", defaultValue: "test@example.org" },
    {
      ...blank("How can we help?", "notes"),
      rules: [{ source: "tracking", op: "equals", value: "internal constant" }],
    },
  ];
  const context = JSON.stringify(surveyContext({ title: "Test", language: "English", fields }));
  expect(context).toContain("How can we help?");
  expect(context).toContain('"source":"tracking"');
  expect(context).not.toContain("internal constant");
  expect(context).not.toContain("test@example.org");
  expect(fields[0]?.defaultValue).toBe("internal constant");
});
