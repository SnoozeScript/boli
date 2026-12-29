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
import { nativeName } from "../src/language";
import { assistant } from "../src/server/assistant";
import { authentication } from "../src/server/auth";
import { campaignClient } from "../src/server/campaigns";
import { database, migrate } from "../src/server/db";
import { sarvam } from "../src/server/sarvam";
import { surveys } from "../src/server/surveys";
import { hasCalling, languages, type Survey } from "../src/shared";

const key = "unit-test-only-operator-access-key";
const draft = {
  title: "Drinking water access",
  language: "Hindi",
  questions: ["क्या आज पानी मिला?"],
};

const example = {
  LIVE_CALLS: "true",
  PUBLIC_URL: "https://example.com",
  SARVAM_ORG_ID: "org",
  SARVAM_WORKSPACE_ID: "ws",
  SARVAM_APP_ID: "agent",
  SARVAM_APP_VERSION: "1",
  SARVAM_AGENT_PHONE: "+12025550100",
  SARVAM_CONNECTION_ID: "tel",
  SARVAM_API_KEY: "test",
};
test("live calling fails closed without setup", () => {
  expect(sarvam({})).toBeUndefined();
  expect(() => sarvam({ LIVE_CALLS: "true" })).toThrow();
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "survey, phone-only dispatch and result handling",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      let token = "";
      let sent = 0;
      const attempt_id = crypto.randomUUID();
      const mock = async (url: URL | string | Request, init?: RequestInit) => {
        sent++;
        expect(String(url)).toBe(
          "https://apps.sarvam.ai/api/outbounds/v1/orgs/org/workspaces/ws/outbounds",
        );
        const body = JSON.parse(String(init?.body));
        expect(body.app_config.app_overrides.initial_language_name).toBe("Hindi");
        expect(body.app_config.app_overrides.initial_bot_message).toContain("किस भाषा");
        expect(JSON.parse(body.app_config.agent_variables.survey_questions)).toEqual(
          draft.questions,
        );
        expect(body.webhook_config.url).toBe("https://example.com/api/sarvam/result");
        token = body.webhook_config.metadata.token;
        return Response.json({ attempt_id });
      };
      const origin = "http://localhost:5173";
      const identity = authentication(db, origin, key);
      const signup = async () => {
        const email = `${crypto.randomUUID()}@example.com`;
        const credentials = { email, password: crypto.randomUUID() };
        const response = await identity.handler(
          new Request(`${origin}/api/auth/sign-up/email`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Origin: origin },
            body: JSON.stringify({ ...credentials, name: "Tester" }),
          }),
        );
        expect(response.status).toBe(200);
        const user = ((await response.json()) as { user: { id: string } }).user;
        const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
        expect(cookie).toContain("boli");
        return {
          id: user.id,
          headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
          credentials,
        };
      };
      const owner = await signup();
      const auth = owner.headers;
      const api = surveys(db, identity, origin, sarvam(example, mock as typeof fetch), owner.id);
      const post = (url: string, body: unknown, app = api) =>
        app.request(url, {
          method: "POST",
          headers: url.includes("workspace") ? auth : {},
          body: JSON.stringify(body),
        });
      const base = "/workspace/surveys";
      expect((await api.request("/workspace/data")).status).toBe(401);
      expect((await api.request(base, { method: "POST" })).status).toBe(401);
      expect((await post(base, { ...draft, questions: [] })).status).toBe(400);
      expect((await post("/workspace/assist", { prompt: "Test" })).status).toBe(403);
      expect(
        (await post("/workspace/demo/speak", { language: "Hindi", text: "Test" })).status,
      ).toBe(403);
      expect((await api.request("/workspace/demo/speak", { method: "POST" })).status).toBe(401);
      const fields = [
        { id: "first", text: "First?", kind: "yesno" },
        {
          id: "second",
          text: "Second?",
          kind: "text",
          rules: [{ source: "first", op: "equals", value: "Yes" }],
        },
      ];
      expect((await post(base, { ...draft, fields: fields.toReversed() })).status).toBe(400);
      const structured = await post(base, { ...draft, fields });
      expect(structured.status).toBe(201);
      const paired = (await structured.json()) as { id: string };
      const refreshed = await api.request("/workspace/data", { headers: auth });
      expect(await refreshed.json()).toMatchObject({
        surveys: [{ questions: ["First?", "Second?"], fields }],
      });
      const response = await post(base, draft);
      expect(response.status).toBe(201);
      const survey = (await response.json()) as { id: string; questions: string[] };
      expect(survey.questions).toEqual(draft.questions);
      const url = `${base}/${survey.id}/calls`;
      const input = {
        mode: "phone",
        phone: "+12025550101",
        id: crypto.randomUUID(),
        consent: true,
      };
      expect((await post(url, { ...input, consent: false })).status).toBe(400);
      expect((await post(url, input, surveys(db, identity, origin))).status).toBe(503);
      expect(
        (await post(url, { mode: "practice", id: crypto.randomUUID(), answers: ["हाँ"] })).status,
      ).toBe(400);
      expect(sent).toBe(0);
      expect((await post(url, input)).status).toBe(202);
      expect((await post(url, input)).status).toBe(409);
      expect(sent).toBe(1);
      const result = {
        attempt_id,
        status: "connected",
        webhook_config: { metadata: { token } },
        final_agent_variables: { answer_1: "नहीं", other: "private" },
      };
      const callback = "/sarvam/result";
      expect((await post(callback, { ...result, attempt_id: "wrong" })).status).toBe(403);
      expect(
        (
          await post(callback, {
            ...result,
            webhook_config: { metadata: { token: "0".repeat(64) } },
          })
        ).status,
      ).toBe(403);
      expect((await post(callback, result)).status).toBe(200);
      expect((await post(callback, { ...result, status: "failed" })).status).toBe(200);
      const data = await (await api.request("/workspace/data", { headers: auth })).text();
      expect(data).toContain("नहीं");
      expect(data).not.toContain("हाँ");
      expect(data).not.toContain("private");
      expect(data).not.toContain(token);
      expect(data).not.toContain(input.phone);
      const other = await signup();
      expect(
        (
          await api.request(url, {
            method: "POST",
            headers: other.headers,
            body: JSON.stringify(input),
          })
        ).status,
      ).toBe(404);
      const hidden = await api.request("/workspace/data", { headers: other.headers });
      expect(await hidden.json()).toEqual({ surveys: [], calls: [], live: false });
      expect(
        (
          await api.request(base, {
            method: "POST",
            headers: { ...auth, Origin: "https://example.com" },
            body: JSON.stringify(draft),
          })
        ).status,
      ).toBe(403);
      const responses = "/workspace/responses";
      const runs = `${responses}?mode=practice`;
      const saveRun = `${base}/${paired.id}/test-responses`;
      const sample = { id: crypto.randomUUID(), answers: ["No", null] };
      const read = async (path: string, headers = auth) =>
        await (await api.request(path, { headers })).json();
      // A title edit must keep the original survey ID and its existing phone answers.
      const rename = `${base}/${survey.id}/rename`;
      const change = {
        previousTitle: draft.title,
        language: draft.language,
        title: "  Updated water survey  ",
      };
      expect((await post(rename, { ...change, title: "  " })).status).toBe(400);
      expect((await post(rename, { ...change, questions: ["Different?"] })).status).toBe(400);
      expect(
        (
          await api.request(rename, {
            method: "POST",
            headers: other.headers,
            body: JSON.stringify(change),
          })
        ).status,
      ).toBe(404);
      const renamed = await post(rename, change);
      expect(renamed.status).toBe(200);
      expect(await renamed.json()).toMatchObject({
        id: survey.id,
        title: "Updated water survey",
        questions: draft.questions,
      });
      expect((await post(rename, { ...change, title: "Stale overwrite" })).status).toBe(409);
      const after = (await read("/workspace/data")) as { surveys: Survey[] };
      expect(after.surveys).toHaveLength(2);
      expect(after.surveys.find((s) => s.id === survey.id)?.title).toBe("Updated water survey");
      expect(await read(`${responses}?survey=${survey.id}`)).toMatchObject({
        total: 1,
        items: [{ answers: ["नहीं"] }],
      });
      const alternate = {
        title: "Water",
        language: "English",
        fields: fields.map((f) => ({ ...f, text: "English question?" })),
      };
      const pathForTitle = `${base}/${paired.id}/rename`;
      const withTranslation = await post(pathForTitle, {
        ...change,
        title: "New title",
        translations: [alternate],
      });
      expect(withTranslation.status).toBe(200);
      const localized = await post(pathForTitle, {
        language: "English",
        title: "Water supply",
        previousTitle: "Water",
      });
      expect(await localized.json()).toMatchObject({
        id: paired.id,
        title: "New title",
        translations: [{ ...alternate, title: "Water supply" }],
      });
      expect((await api.request(responses)).status).toBe(401);
      expect((await api.request(`${responses}?page=-1`, { headers: auth })).status).toBe(400);
      expect(
        (
          await api.request(saveRun, {
            method: "POST",
            headers: other.headers,
            body: JSON.stringify(sample),
          })
        ).status,
      ).toBe(404);
      expect((await post(saveRun, { ...sample, answers: ["No", "Skipped!"] })).status).toBe(400);
      expect((await post(saveRun, { ...sample, answers: ["", null] })).status).toBe(400);
      expect((await post(saveRun, sample)).status).toBe(201);
      expect((await post(saveRun, sample)).status).toBe(200);
      expect(await read(runs)).toMatchObject({
        total: 1,
        items: [{ answers: ["No", null], mode: "practice", campaignId: null, campaignName: null }],
      });
      expect(await read(responses)).toMatchObject({
        total: 1,
        items: [{ answers: ["नहीं"], mode: "phone", campaignId: null, campaignName: null }],
      });
      expect(await read(`${responses}?survey=${paired.id}`)).toMatchObject({ total: 0, items: [] });
      expect(await read(runs, other.headers)).toMatchObject({ total: 0, items: [] });
      expect(await read(responses, other.headers)).toMatchObject({ total: 0, items: [] });
      expect(JSON.stringify(await read("/workspace/data"))).not.toContain(sample.id);
      const path = `${base}/${survey.id}/campaigns`;
      const campaignId = crypto.randomUUID(),
        cohortId = crypto.randomUUID();
      let callbackToken = "",
        dispatches = 0;
      const client = campaignClient(example, async (url, init) => {
        const endpoint = String(url);
        expect(
          endpoint.startsWith(
            "https://apps.sarvam.ai/api/scheduling/v1/orgs/org/workspaces/ws/campaigns",
          ),
        ).toBe(true);
        expect(new Headers(init?.headers).get("X-API-Key")).toBe(example.SARVAM_API_KEY);
        if (init?.method === "GET")
          return Response.json(
            endpoint.includes("cohorts")
              ? { cohort_id: cohortId, status: "completed", result: { rejected_records: 0 } }
              : { campaign_id: campaignId, status: "active" },
          );
        dispatches++;
        const body = JSON.parse(String(init?.body));
        if (endpoint.endsWith("/cohorts/stream")) {
          expect(body.users[0].user_phone_number).toBe(input.phone);
          expect(JSON.parse(body.users[0].app_variables.survey_questions)).toEqual(draft.questions);
          return Response.json({ cohort_id: cohortId, status: "processing" });
        }
        expect(body.app_config.retry_config.max_retries).toBe(0);
        expect(body.allowed_schedule.timezone).toBe("Asia/Kolkata");
        expect(body.start_timestamp).toContain("T04:30:00");
        callbackToken = body.app_config.webhook_config.metadata.token;
        return Response.json({ campaign_id: campaignId, status: "scheduled" });
      });
      const campaigns = surveys(
        db,
        identity,
        origin,
        sarvam(example, mock as typeof fetch),
        owner.id,
        undefined,
        client,
      );
      const dataIn = {
        agentBinding: client?.agent.binding,
        id: crypto.randomUUID(),
        name: "Water",
        date: new Date(Date.now() + 172800000).toISOString().slice(0, 10),
        from: "10:00",
        to: "11:00",
        phones: [input.phone, "+12025550102", "+12025550103"],
        consent: true,
      };
      const deviceSurvey = await post(base, {
        title: "Photo",
        language: "English",
        fields: [{ kind: "image", id: "upload", text: "Choose a photo" }],
      });
      expect(deviceSurvey.status).toBe(400);
      const unsupported = await post(base, { ...draft, language: "Bodo" });
      expect(unsupported.status).toBe(201);
      const unsupportedId = ((await unsupported.json()) as { id: string }).id;
      expect(
        (await post(`${base}/${unsupportedId}/calls`, { ...input, id: crypto.randomUUID() }))
          .status,
      ).toBe(400);
      expect((await post(`${base}/${unsupportedId}/campaigns`, dataIn, campaigns)).status).toBe(
        400,
      );
      expect(sent).toBe(1);
      expect((await campaigns.request(path)).status).toBe(401);
      expect((await campaigns.request(path, { headers: other.headers })).status).toBe(403);
      const details = `${path}?details=true`;
      expect((await campaigns.request(details, { headers: other.headers })).status).toBe(403);
      expect((await post(path, dataIn)).status).toBe(403);
      for (const patch of [
        { consent: false },
        { phones: [input.phone, input.phone] },
        { phones: ["9876543210"] },
        { timezone: "IST" },
        { to: "10:02", phones: Array.from({ length: 121 }, (_, n) => `+1202555${1000 + n}`) },
        { to: "10:01" },
        { date: "2000-01-01" },
      ]) {
        expect((await post(path, { ...dataIn, ...patch }, campaigns)).status).toBe(400);
      }
      expect(
        (await post(path, { ...dataIn, agentBinding: "previous-version" }, campaigns)).status,
      ).toBe(409);
      expect(dispatches).toBe(0);
      expect((await post(path, dataIn, campaigns)).status).toBe(202);
      expect((await post(path, dataIn, campaigns)).status).toBe(409);
      expect(dispatches).toBe(2);
      expect(await (await post(path, { check: dataIn.id }, campaigns)).json()).toEqual({
        status: "active · Import completed",
      });
      const schedules = "/workspace/campaigns";
      expect((await api.request(schedules)).status).toBe(401);
      expect(await read(schedules, other.headers)).toEqual([]);
      const historyRows = await read(schedules);
      expect(historyRows).toMatchObject([
        {
          id: dataIn.id,
          surveyId: survey.id,
          name: "Water",
          status: "active · Import completed",
          recipients: 3,
          attempts: 0,
        },
      ]);
      for (const privateValue of [
        callbackToken,
        input.phone,
        example.SARVAM_AGENT_PHONE,
        campaignId,
        cohortId,
      ])
        expect(JSON.stringify(historyRows)).not.toContain(privateValue);
      const list = await (await campaigns.request(path, { headers: auth })).text();
      expect(list).toContain("Water");
      expect(list).not.toContain(callbackToken);
      expect(list).not.toContain(input.phone);
      expect(list).not.toContain(example.SARVAM_AGENT_PHONE);
      const readDetails = async () => (await campaigns.request(details, { headers: auth })).json();
      expect(await readDetails()).toMatchObject({
        agent: { phone: example.SARVAM_AGENT_PHONE, version: 1 },
        campaigns: [{ id: dataIn.id, attempts: 0, connected: 0, responses: 0 }],
      });
      const filtered = `${responses}?mode=phone&campaign=${dataIn.id}`;
      const metadata = { id: dataIn.id, surveyId: survey.id, name: dataIn.name };
      expect(await read(filtered)).toEqual({ campaign: metadata, total: 0, size: 25, items: [] });
      expect((await api.request(filtered)).status).toBe(401);
      expect((await api.request(`${runs}&campaign=${dataIn.id}`, { headers: auth })).status).toBe(
        400,
      );
      expect((await api.request(`${responses}?campaign=invalid`, { headers: auth })).status).toBe(
        400,
      );
      for (const [url, headers] of [
        [filtered, other.headers],
        [`${filtered}&survey=${paired.id}`, auth],
        [`${responses}?campaign=${campaignId}`, auth],
      ] as const) {
        const missing = await api.request(url, { headers });
        expect(missing.status).toBe(404);
        expect(await missing.json()).toEqual({ error: "Campaign not found." });
      }
      const event = {
        attempt_id: crypto.randomUUID(),
        campaign_id: campaignId,
        cohort_id: cohortId,
        metadata: { token: callbackToken },
        completion_status: "completed",
        connectivity_status: "connected",
        final_agent_variables: { answer_1: "private", survey_answers: '{"answer_1":"private"}' },
        output_agent_variables: {
          answer_1: "private",
          survey_answers: '{"answer_1":"Campaign response"}',
        },
      };
      const receive = (patch: object) =>
        post("/sarvam/campaign", { ...event, ...patch }, campaigns);
      expect((await receive({ metadata: { token: "0".repeat(64) } })).status).toBe(403);
      expect((await receive({ cohort_id: "unrelated" })).status).toBe(403);
      expect((await receive({})).status).toBe(200);
      expect((await receive({})).status).toBe(200);
      expect(
        (
          await receive({
            attempt_id: crypto.randomUUID(),
            output_agent_variables: { answer_1: "private", survey_answers: "{}" },
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await receive({
            attempt_id: crypto.randomUUID(),
            connectivity_status: "no_answer",
          })
        ).status,
      ).toBe(200);
      const updated = await readDetails();
      expect(await read(schedules)).toEqual(updated.campaigns);
      expect(updated).toMatchObject({
        campaigns: [{ id: dataIn.id, recipients: 3, attempts: 3, connected: 2, responses: 1 }],
      });
      const onlyCampaign = await read(`${filtered}&survey=${survey.id}`);
      expect(onlyCampaign).toMatchObject({
        campaign: metadata,
        total: 1,
        items: [
          {
            mode: "phone",
            surveyId: survey.id,
            campaignId: dataIn.id,
            campaignName: dataIn.name,
            answers: ["Campaign response"],
          },
        ],
      });
      expect(await read(`${responses}?campaign=${dataIn.id}`)).toEqual(onlyCampaign);
      expect(JSON.stringify(onlyCampaign)).not.toContain(campaignId);
      expect(JSON.stringify(onlyCampaign)).not.toContain(callbackToken);
      expect(JSON.stringify(onlyCampaign)).not.toContain(input.phone);
      expect(JSON.stringify(updated)).not.toContain(callbackToken);
      expect(JSON.stringify(updated)).not.toContain(input.phone);
      const history = await (await campaigns.request("/workspace/data", { headers: auth })).text();
      expect(history.match(/Campaign response/g)).toHaveLength(1);
      expect(history).not.toContain("private");
      expect(await read(responses)).toMatchObject({
        total: 2,
        items: [
          { campaignName: dataIn.name, campaignId: dataIn.id },
          { campaignName: null, campaignId: null },
        ],
      });
      expect(JSON.stringify(await read(responses))).toContain("Campaign response");
      expect(JSON.stringify(await read(responses))).not.toContain(callbackToken);

      const branched = await post(base, {
        title: "Water service",
        language: "English",
        fields: [...fields, { id: "rating", text: "Rate the service", kind: "rating", max: 5 }],
      });
      expect(branched.status).toBe(201);
      const branch = (await branched.json()) as { id: string };
      const connected = async (survey_answers: string) => {
        const id = crypto.randomUUID();
        const attempt = crypto.randomUUID();
        let callbackToken = "";
        const direct = surveys(
          db,
          identity,
          origin,
          async (_survey, _phone, token) => {
            callbackToken = token;
            return attempt;
          },
          owner.id,
        );
        expect((await post(`${base}/${branch.id}/calls`, { ...input, id }, direct)).status).toBe(
          202,
        );
        const receipt = await post(callback, {
          attempt_id: attempt,
          status: "connected",
          webhook_config: { metadata: { token: callbackToken } },
          final_agent_variables: {
            answer_1: "Yes",
            answer_2: "4",
            survey_answers: '{"answer_1":"Yes"}',
          },
          output_agent_variables: { answer_1: "Yes", answer_2: "4", survey_answers },
        });
        expect(receipt.status).toBe(200);
        return id;
      };
      const answered = await connected('{"answer_1":"No","answer_3":"4"}');
      const unanswered = await connected("{}");
      expect(await read(`${responses}?survey=${branch.id}`)).toMatchObject({
        total: 1,
        items: [{ id: answered, answers: ["No", null, "4"] }],
      });
      expect(await read("/workspace/data")).toMatchObject({
        calls: expect.arrayContaining([
          expect.objectContaining({
            id: unanswered,
            status: "connected",
            answers: [null, null, null],
          }),
        ]),
      });

      const timeout = surveys(
        db,
        identity,
        origin,
        async () => {
          throw new Error("timeout");
        },
        owner.id,
      );
      expect((await post(url, { ...input, id: crypto.randomUUID() }, timeout)).status).toBe(502);
      let submissions = 0;
      const interrupted = surveys(
        db,
        identity,
        origin,
        undefined,
        owner.id,
        undefined,
        campaignClient(example, async () => {
          submissions++;
          throw new Error("timeout");
        }),
      );
      const attempt = { ...dataIn, timezone: "UTC", id: crypto.randomUUID() };
      expect((await post(path, attempt, interrupted)).status).toBe(502);
      expect((await post(path, attempt, interrupted)).status).toBe(409);
      expect(submissions).toBe(1);
      const saved = new Map<string, string>();
      for (const language of languages) {
        const text = nativeName(language);
        const create = await post(base, {
          title: text,
          language,
          fields: fields.map((f) => ({ ...f, text })),
        });
        expect(create.status).toBe(201);
        const { id } = (await create.json()) as Survey;
        saved.set(id, language);
        const answers = ["Yes", text];
        expect(
          (await post(`${base}/${id}/test-responses`, { id: crypto.randomUUID(), answers })).status,
        ).toBe(201);
        expect(await read(`${runs}&survey=${id}`)).toMatchObject({
          total: 1,
          items: [{ answers }],
        });
        if (!hasCalling(language)) {
          expect(
            (await post(`${base}/${id}/calls`, { ...input, id: crypto.randomUUID() })).status,
          ).toBe(400);
        }
      }
      const workspace = (await read("/workspace/data")) as { surveys: Survey[] };
      for (const survey of workspace.surveys) {
        if (!saved.has(survey.id)) continue;
        expect(saved.get(survey.id)).toBe(survey.language);
        expect(survey.title).toBe(nativeName(survey.language));
        expect(survey.fields?.[1]?.rules[0]?.value).toBe("Yes");
        saved.delete(survey.id);
      }
      expect(saved.size).toBe(0);
      const logout = await identity.handler(
        new Request(`${origin}/api/auth/sign-out`, { method: "POST", headers: auth, body: "{}" }),
      );
      expect(logout.ok).toBe(true);
      expect((await api.request("/workspace/data", { headers: auth })).status).toBe(401);
      const login = await identity.handler(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify(owner.credentials),
        }),
      );
      expect(login.ok).toBe(true);
    } finally {
      await db.$client.close();
    }
  },
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "workspace chat uses only the caller's selected model, context and bounded turn history",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      const origin = "http://localhost:5173";
      const identity = authentication(db, origin, key);
      const auth = await identity.api.signUpEmail({
        body: {
          name: "Tester",
          email: `${crypto.randomUUID()}@example.com`,
          password: crypto.randomUUID(),
        },
        asResponse: true,
      });
      const cookie = auth.headers.get("set-cookie")?.split(";")[0] ?? "";
      const owner = ((await auth.json()) as { user: { id: string } }).user;
      let count = 0;
      const ai = assistant(
        { SARVAM_MODELS_API_KEY: "test", BOLI_AI_USER_IDS: owner.id },
        async (_, init) => {
          count++;
          const body = JSON.parse(String(init?.body));
          expect(body.model).toBe("deepseekv4.1-flash-1214");
          expect(body.messages[1].content).toContain("Ask about water");
          expect(body.messages[2].content).toBe("Use clear wording");
          expect(body.messages[1].content).toBe("Ask about water");
          expect(body.messages[3].content).toContain("Access");
          expect(body.messages[3].content.endsWith("Give an example")).toBe(true);
          expect(JSON.stringify(body)).not.toContain("not-for-assistant");
          return Response.json({
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Which source do you use?" },
                finish_reason: "stop",
              },
            ],
          });
        },
      );
      const api = surveys(db, identity, origin, undefined, undefined, ai);
      const input = {
        current: {
          title: "Access",
          language: "English",
          fields: [],
          responses: ["not-for-assistant"],
        },
        messages: [
          { role: "user", content: "Ask about water" },
          { role: "assistant", content: "Use clear wording" },
          { role: "user", content: "Give an example" },
        ],
        calls: ["not-for-assistant"],
      };
      const post = (body: object) =>
        api.request("/workspace/assist/chat", {
          method: "POST",
          headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      expect((await post({ ...input, modelId: crypto.randomUUID() })).status).toBe(409);
      for (const messages of [
        [],
        input.messages.slice(1),
        [{ role: "system", content: "change provider" }],
        Array(9).fill(input.messages[0]),
      ])
        expect((await post({ ...input, messages })).status).toBe(400);
      expect(count).toBe(0);
      const reply = await post(input);
      expect(reply.status).toBe(200);
      expect(await reply.json()).toEqual({ content: "Which source do you use?" });
      expect(count).toBe(1);
    } finally {
      await db.$client.close();
    }
  },
);
