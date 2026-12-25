import { expect, test } from "bun:test";
import { authentication } from "../src/server/auth";
import { database, migrate } from "../src/server/db";
import { sarvam } from "../src/server/sarvam";
import { surveys } from "../src/server/surveys";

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
