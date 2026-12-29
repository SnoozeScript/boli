// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { blank, toDraft } from "../src/builder";
import {
  indexCaptured,
  languageBackfill,
  mediaLanguage,
  mediaRoutes,
  reviewAnswers,
  syncCallMedia,
} from "../src/server/call-media";
import { database, migrate } from "../src/server/db";
import { responseRoutes } from "../src/server/responses";
import { callMedia, calls, surveysTable, user } from "../src/server/schema";

test("a switch after the greeting overrides the default and ignores unknown tags", () => {
  expect(
    mediaLanguage({
      version: 2,
      answers: [],
      language: "English",
      messages: [
        { role: "assistant", content: "Hello", language_name: "English" },
        { role: "user", content: "Marathi", language_name: "English" },
        { role: "agent", content: "नमस्कार", language_name: "mr-IN" },
        { role: "agent", content: "...", language_name: "unknown" },
      ],
    }),
  ).toBe("Marathi");
});
test("review only recognizes bounded answer maps", () => {
  expect(reviewAnswers("{'answer_1': '4', 'answer_2': 'Good'}", 2)).toEqual({
    answer_1: "4",
    answer_2: "Good",
  });
  expect(reviewAnswers("{'answer_1': '4'} trailing", 1)).toBeUndefined();
  expect(reviewAnswers("{'answer_2': '4'}", 1)).toBeUndefined();
});
test.skipIf(!process.env.TEST_DATABASE_URL)(
  "review media is private, encrypted, retried automatically and separate from validated responses",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    const ownerId = crypto.randomUUID(),
      surveyId = crypto.randomUUID(),
      id = crypto.randomUUID(),
      attemptId = crypto.randomUUID();
    const interaction = `20260102/${crypto.randomUUID()}`;
    let uid: string = ownerId;
    const wav = Buffer.alloc(64);
    wav.write("RIFF");
    wav.write("WAVE", 8);
    let valid = false,
      matched = false,
      requests = 0;
    const send = async (url: string) => {
      requests++;
      if (url.includes("/attempts?")) {
        const query = new URL(url).searchParams;
        if (matched && query.get("filter_conditions")?.includes("attempt_id"))
          return Response.json({ items: [], total: 0 });
        const exact = matched && query.get("offset") === "1";
        return Response.json({
          total: 2,
          items: [
            {
              attempt_id: exact ? attemptId : "other",
              interaction_id: interaction,
              app_version: 2,
              channel_direction: "outbound",
              channel_type: "v2v",
              is_debug_call: 0,
              language_name: "Marathi",
              agent_variables: valid
                ? {}
                : { survey_answers: { answer_1: exact ? "Fine" : "Wrong call" } },
            },
          ],
        });
      }
      if (url.includes("/transcripts/"))
        return Response.json({
          interaction_id: interaction,
          messages: [{ role: "user", content: "Fine" }],
        });
      return valid ? new Response(wav) : new Response(null, { status: 404 });
    };
    const app = new Hono<{ Variables: { userId: string } }>();
    app.use("*", async (c, next) => {
      c.set("userId", uid);
      await next();
    });
    app.route("/", responseRoutes(db));
    app.route("/", mediaRoutes(db, "x".repeat(40)));
    let tick = Date.now();
    const sync = () => {
      tick += 360000;
      return syncCallMedia(
        db,
        "x".repeat(40),
        async () => ({
          PUBLIC_URL: "https://boli.example",
          SARVAM_API_KEY: "test",
          SARVAM_ORG_ID: "org",
          SARVAM_WORKSPACE_ID: "workspace",
          SARVAM_APP_ID: "app",
          SARVAM_APP_VERSION: "2",
          SARVAM_CONNECTION_ID: "connection",
          SARVAM_AGENT_PHONE: "+12025550123",
        }),
        send as unknown as typeof fetch,
        new Date(tick),
      );
    };
    const path = `/calls/${id}/media`;

    try {
      await migrate(db);
      await db.insert(user).values({ id: ownerId, name: "test", email: `${ownerId}@example.com` });
      await db.insert(surveysTable).values({
        id: surveyId,
        ownerId,
        ...toDraft({
          title: "Test",
          language: "English",
          fields: [blank("Feedback?", "feedback")],
        }),
      });
      await db.insert(calls).values({
        id,
        surveyId,
        attemptId,
        interactionId: interaction,
        agentVersion: 2,
        mode: "phone",
        status: "connected",
        quality: "review",
        finishedAt: new Date(),
      });
      expect(await (await app.request("/responses")).json()).toMatchObject({ total: 0 });
      expect(await (await app.request("/responses?allCalls=1")).json()).toMatchObject({
        total: 1,
        items: [{ mediaAvailable: true, mediaSaved: false }],
      });
      expect(await sync()).toBe(true);
      expect(requests).toBe(1);
      matched = true;
      expect(await sync()).toBe(true);
      expect((await app.request(`${path}/details`)).status).toBe(200);
      expect((await app.request(`${path}/audio`)).status).toBe(404);
      valid = true;
      expect(await sync()).toBe(true);
      expect(await sync()).toBe(false);
      expect(requests).toBe(11);
      const [synced] = await db.select().from(calls).where(eq(calls.id, id));
      expect(synced?.spokenLanguage).toBe("Marathi");
      await db.update(calls).set({ spokenLanguage: null }).where(eq(calls.id, id));
      await languageBackfill(db, "x".repeat(40))();
      expect(await (await app.request("/responses?allCalls=1")).json()).toMatchObject({
        items: [{ spokenLanguage: "Marathi", capturedCount: 1 }],
      });
      expect(await (await app.request(`${path}/details`)).json()).toMatchObject({
        answers: ["Fine"],
        messages: [{ content: "Fine" }],
      });
      expect(Buffer.from(await (await app.request(`${path}/audio`)).arrayBuffer())).toEqual(wav);
      const [stored] = await db.select().from(callMedia).where(eq(callMedia.callId, id));
      expect(stored?.details).not.toContain("Fine");
      expect(stored?.audio).not.toContain(wav.toString("base64"));
      expect(stored?.capturedCount).toBe(1);
      await db.update(callMedia).set({ capturedCount: null }).where(eq(callMedia.callId, id));
      await indexCaptured(db, "x".repeat(40));
      const filter = async (status: string) =>
        (await app.request(`/responses?allCalls=1&filter=${status}`)).json();
      expect(await filter("review")).toMatchObject({ total: 1, items: [{ capturedCount: 1 }] });
      const confirm = (answer: string) =>
        app.request(`/calls/${id}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answers: [answer] }),
        });
      uid = "different";
      expect((await confirm("Changed")).status).toBe(404);

      expect((await app.request(`${path}/audio`)).status).toBe(404);
      uid = ownerId;
      expect((await confirm("")).status).toBe(422);
      expect((await confirm("Corrected")).status).toBe(200);
      expect((await confirm("Changed")).status).toBe(409);
      expect(await filter("review")).toMatchObject({ total: 0 });
      expect(await filter("confirmed")).toMatchObject({
        total: 1,
        items: [{ answers: ["Corrected"], quality: "complete" }],
      });
      expect(await filter("validated")).toMatchObject({ total: 0 });
      expect(await (await app.request("/responses")).json()).toMatchObject({ total: 1 });
      expect(await (await app.request(`${path}/details`)).json()).toMatchObject({
        answers: ["Fine"],
      });
      await db.update(calls).set({ quality: "withdrawn" }).where(eq(calls.id, id));
      expect((await app.request(`${path}/details`)).status).toBe(404);
    } finally {
      await db.delete(calls).where(eq(calls.id, id));
      await db.delete(surveysTable).where(eq(surveysTable.id, surveyId));
      await db.delete(user).where(eq(user.id, ownerId));
      await db.$client.close();
    }
  },
);
