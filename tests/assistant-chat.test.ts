import { expect, test } from "bun:test";
import type { AssistantReply, Discussion } from "../src/assistant";
import { formSchema } from "../src/builder";
import { assistant } from "../src/server/assistant";
import { authentication } from "../src/server/auth";
import { database, migrate } from "../src/server/db";
import { surveys } from "../src/server/surveys";
import type { Workspace } from "../src/shared";

type Step = string | { name: string; input: object };
type ModelRequest = {
  tools: { function: { name: string } }[];
  messages: { role: string; content: string }[];
};

function completion(step: Step) {
  const message =
    typeof step === "string"
      ? { role: "assistant", content: step }
      : {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: crypto.randomUUID(),
              type: "function",
              function: { name: step.name, arguments: JSON.stringify(step.input) },
            },
          ],
        };
  return Response.json({
    choices: [
      { index: 0, message, finish_reason: typeof step === "string" ? "stop" : "tool_calls" },
    ],
  });
}

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "assistant tools read only the signed-in workspace and stage survey changes without saving",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      const origin = "http://localhost:5173";
      const identity = authentication(db, origin, "unit-test-only-assistant-signing-key");
      async function signup() {
        const response = await identity.api.signUpEmail({
          body: {
            name: "Survey tester",
            email: `${crypto.randomUUID()}@example.com`,
            password: crypto.randomUUID(),
          },
          asResponse: true,
        });
        expect(response.status).toBe(200);
        const { user } = (await response.json()) as { user: { id: string } };
        const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
        return {
          id: user.id,
          headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
        };
      }
      const owner = await signup();
      const other = await signup();
      const requests: ModelRequest[] = [];
      let script: Step[] = [];
      const ai = assistant(
        { SARVAM_MODELS_API_KEY: "test", BOLI_AI_USER_IDS: owner.id },
        async (_, init) => {
          requests.push(JSON.parse(String(init?.body)));
          const step = script.shift();
          if (step === undefined) throw new Error("Unexpected model call after final step");
          return completion(step);
        },
      );
      const api = surveys(db, identity, origin, undefined, undefined, ai);
      const post = (path: string, body: object, { headers } = owner) =>
        api.request(`/workspace/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
      const saved = async ({ headers } = owner) => {
        const response = await api.request("/workspace/data", { headers });
        expect(response.status).toBe(200);
        return ((await response.json()) as Workspace).surveys;
      };
      const original = formSchema.parse({
        title: "Water collection",
        language: "English",
        fields: [
          { id: "away", kind: "yesno", text: "Do you collect water outside?", required: true },
          {
            id: "time",
            kind: "integer",
            text: "How many minutes?",
            min: 0,
            rules: [{ source: "away", op: "equals", value: "Yes" }],
          },
        ],
      });
      const privateSurvey = {
        title: "Other household survey",
        language: "English",
        fields: [{ id: "away", kind: "yesno", text: "Private household question?" }],
      };
      const created = await post("surveys", original);
      const privateCreated = await post("surveys", privateSurvey, other);
      expect(created.status).toBe(201);
      expect(privateCreated.status).toBe(201);
      const { id: surveyId } = (await created.json()) as { id: string };
      const { id: otherId } = (await privateCreated.json()) as { id: string };
      const before = await saved();
      const otherBefore = await saved(other);

      async function ask(
        content: string,
        steps: Step[],
        options: Partial<Discussion> & { page?: string } = {},
      ) {
        requests.length = 0;
        script = [...steps];
        const response = await post("assist/chat", {
          mode: "auto",
          page: "Surveys",
          current: { title: "", language: "English", fields: [] },
          messages: [{ role: "user", content }],
          ...options,
        });
        expect(response.status).toBe(200);
        expect(requests).toHaveLength(steps.length);
        const result = (await response.json()) as AssistantReply;
        const visible = JSON.stringify([requests, result]);
        expect(visible).not.toContain(privateSurvey.title);
        expect(visible).not.toContain("Private household question?");
        return result;
      }
      const listed = await ask(
        "List my surveys",
        [{ name: "listSurveys", input: {} }, original.title],
        { mode: "chat" },
      );
      const tools = requests[0]?.tools.map((entry) => entry.function.name);
      expect(tools).toContain("listSurveys");
      expect(tools).not.toContain("createSurvey");
      expect(tools).not.toContain("editSurvey");
      expect(requests[1]?.messages.at(-1)).toMatchObject({ role: "tool" });
      expect(requests[1]?.messages.at(-1)?.content).toContain(surveyId);
      expect(listed.activity).toEqual(["listSurveys"]);
      expect(listed.content).toBe(original.title);
      expect(listed.proposal).toBeUndefined();

      const patch = { id: "away", text: "Do you leave home to collect drinking water?" };
      const fields = [patch];
      const edit = await ask("Clarify the first question in Water collection", [
        { name: "readSurvey", input: { surveyId } },
        { name: "editSurvey", input: { surveyId, fields } },
      ]);
      expect(requests[1]?.messages.at(-1)?.content).toContain("How many minutes?");
      const revised = {
        ...original,
        fields: original.fields.map((f) => (f.id === patch.id ? { ...f, ...patch } : f)),
      };
      expect(edit.activity).toEqual(["readSurvey", "editSurvey"]);
      expect(edit.proposal).toEqual({ source: original, draft: revised });

      for (const name of ["readSurvey", "editSurvey"]) {
        const result = await ask("Find the specified survey", [
          {
            name,
            input: name === "readSurvey" ? { surveyId: otherId } : { surveyId: otherId, fields },
          },
          "Survey unavailable.",
        ]);
        expect(result.proposal).toBeUndefined();
      }
      const creation = await ask("Create a water survey", [
        { name: "createSurvey", input: original },
      ]);
      expect(creation.proposal).toEqual({ draft: original });
      const local = { ...original, title: "My unsaved changes" };
      const inBuilder = await ask(
        "Clarify my first question",
        [{ name: "editSurvey", input: { surveyId: "current", fields } }],
        { page: "Builder", current: local },
      );
      expect(inBuilder.proposal).toMatchObject({ draft: { ...revised, title: local.title } });
      const broken = await ask("Remove the question used in the follow-up condition", [
        { name: "editSurvey", input: { surveyId, remove: ["away"] } },
        "The follow-up still needs its condition.",
      ]);
      expect(requests[1]?.messages.at(-1)?.content).toContain("error");
      expect(broken.proposal).toBeUndefined();
      expect(await saved()).toEqual(before);
      expect(await saved(other)).toEqual(otherBefore);
    } finally {
      await db.$client.close();
    }
  },
);
