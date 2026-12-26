import { expect, test } from "bun:test";
import { type AssistantReply, type Discussion, parseProposal } from "../src/assistant";
import { formSchema, walk } from "../src/builder";
import { assistant } from "../src/server/assistant";
import { assistantTurn } from "../src/server/assistant-actions";
import { authentication } from "../src/server/auth";
import { type Database, database, migrate } from "../src/server/db";
import { surveys } from "../src/server/surveys";
import type { Workspace } from "../src/shared";

type Step = string | { name: string; input: object };
type ModelRequest = {
  tools: { function: { name: string; parameters: unknown } }[];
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

test("the SDK advertises editable field properties and preserves other conditions through a real tool round trip", async () => {
  const current = formSchema.parse({
    title: "Service",
    language: "English",
    fields: [
      { id: "ok", kind: "yesno", text: "May I continue?", required: true },
      {
        id: "rating",
        kind: "single",
        text: "Service?",
        options: ["Good", "Bad"],
        required: true,
        rules: [{ source: "ok", op: "equals", value: "Yes" }],
      },
    ],
  });
  const messages = [
    { role: "user" as const, content: "End on refusal and clarify the second question." },
  ];
  const turn = assistantTurn({} as Database, "local", { current, messages }, true);
  const requests: ModelRequest[] = [];
  const route = { to: "@end", match: "all", rules: [{ source: "ok", op: "equals", value: "No" }] };
  const ai = assistant(
    { SARVAM_MODELS_API_KEY: "stub", BOLI_AI_USER_IDS: "local" },
    async (_, init) => {
      requests.push(JSON.parse(String(init?.body)));
      return completion({
        name: "editSurvey",
        input: {
          surveyId: "current",
          fields: [
            { id: "ok", routes: [route] },
            { id: "rating", text: "How was your service?" },
          ],
        },
      });
    },
  );
  await ai?.chat(messages, new AbortController().signal, turn);
  expect(requests).toHaveLength(1);
  for (const name of ["createSurvey", "editSurvey"]) {
    const params = requests[0]?.tools.find((t) => t.function.name === name)?.function.parameters;
    expect(params).toMatchObject({
      properties: {
        fields: {
          items: {
            required:
              name === "editSurvey" ? ["id"] : expect.arrayContaining(["id", "text", "kind"]),
            properties: {
              text: expect.anything(),
              kind: expect.anything(),
              rules: expect.anything(),
              routes: expect.anything(),
            },
          },
        },
      },
    });
    for (const key of ["source", "op", "value", "to", "match"])
      expect(JSON.stringify(params)).toContain(`"${key}"`);
  }
  const proposal = turn.proposal?.draft;
  if (!proposal) throw new Error("No proposal");
  const original = current.fields[1];
  if (!original) throw new Error("Missing choice question");
  expect(proposal.fields[1]).toEqual({ ...original, text: "How was your service?" });
  expect(walk(proposal.fields, new Map([["ok", "No"]])).current).toBeUndefined();
  expect(walk(proposal.fields, new Map([["ok", "Yes"]])).current?.id).toBe("rating");
});

test("reject malformed nested properties in both draft and tool calling paths", async () => {
  const bad = {
    title: "Consent",
    language: "English",
    fields: [
      {
        id: "consent",
        text: "Consent?",
        kind: "yesno",
        routes: [
          {
            to: "@end",
            match: "all",
            rules: [],
            condition: { source: "consent", op: "equals", value: "No" },
          },
        ],
      },
    ],
  };
  expect(() => parseProposal(JSON.stringify(bad), "English")).toThrow();
  const messages = [{ role: "user" as const, content: "Ask for consent." }];
  const turn = assistantTurn(
    {} as Database,
    "local",
    { current: { title: "", language: "English", fields: [] }, messages },
    true,
  );
  let tried = false;
  const ai = assistant({ SARVAM_MODELS_API_KEY: "stub", BOLI_AI_USER_IDS: "local" }, async () => {
    if (tried) return completion("Please review the condition.");
    tried = true;
    return completion({ name: "createSurvey", input: bad });
  });
  await ai?.chat(messages, new AbortController().signal, turn);
  expect(turn.proposal).toBeUndefined();
});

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
      const document = "Service questionnaire. Ask how long water collection takes. ".repeat(75);
      const fromFile = await ask(
        "Turn the attached document into a survey.",
        [{ name: "createSurvey", input: original }],
        { document, includeAnswers: true },
      );
      expect(fromFile.proposal?.draft).toEqual(original);
      expect(requests[0]?.messages.at(-1)?.content).toContain(document.trim());
      expect(requests[0]?.tools.map((t) => t.function.name)).toEqual(["createSurvey"]);
      expect(JSON.stringify(fromFile)).not.toContain(document.trim());
      expect(await saved()).toEqual(before);
      expect(await saved(other)).toEqual(otherBefore);
    } finally {
      await db.$client.close();
    }
  },
);
