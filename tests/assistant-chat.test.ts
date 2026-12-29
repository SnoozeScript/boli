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

const draft = formSchema.parse({
  title: "Workshops",
  language: "English",
  fields: [
    { id: "join", text: "Do you want to join?", kind: "yesno", participation: true },
    { id: "topic", text: "Which topic?", kind: "single", options: ["Music", "Dance"] },
  ],
});
async function runAgent(content: string, steps: Step[]) {
  const messages = [{ role: "user" as const, content }];
  const progress: string[] = [];
  const turn = assistantTurn(
    {} as Database,
    "local",
    { current: draft, messages },
    true,
    {},
    (name) => progress.push(name),
  );
  const requests: ModelRequest[] = [];
  const ai = assistant(
    { SARVAM_MODELS_API_KEY: "stub", BOLI_AI_USER_IDS: "local" },
    async (_, init) => {
      requests.push(JSON.parse(String(init?.body)));
      const step = steps.shift();
      if (!step) throw new Error("Unexpected request");
      return completion(step);
    },
  );
  const reply = await ai?.chat(messages, new AbortController().signal, turn);
  expect(steps).toHaveLength(0);
  return { turn, requests, progress, reply };
}

test("a working draft can be inspected, tested and repaired without proposing intermediate changes", async () => {
  const steps = [
    {
      name: "editSurvey",
      input: {
        surveyId: "current",
        continueEditing: true,
        fields: [
          {
            id: "why",
            text: "Why?",
            kind: "text",
            rules: [{ source: "topic", op: "equals", value: "Music" }],
          },
        ],
      },
    },
    { name: "inspectSurvey", input: {} },
    {
      name: "testSurvey",
      input: {
        examples: [
          { id: "join", answer: "Yes" },
          { id: "topic", answer: "Music" },
        ],
      },
    },
    { name: "editSurvey", input: { surveyId: "current", remove: ["topic"] } },
    {
      name: "editSurvey",
      input: {
        surveyId: "current",
        continueEditing: true,
        renameOptions: [{ id: "topic", from: "Music", to: "Singing" }],
      },
    },
    { name: "finishSurvey", input: {} },
  ];
  const names = steps.map((s) => s.name);
  const { turn, requests, progress } = await runAgent("Add a follow-up, test and refine it", steps);
  expect(progress).toEqual(names);
  expect(requests[2]?.messages.at(-1)?.content).toContain("Why?");
  expect(requests[3]?.messages.at(-1)?.content).toContain('"nextQuestion":"why"');
  expect(requests[4]?.messages.at(-1)?.content).toContain("availableIds");
  expect(turn.proposal?.draft.fields[2]?.rules[0]?.value).toBe("Singing");
  expect(turn.proposal?.source).toEqual(draft);
  expect(draft.fields).toHaveLength(2);
  expect(turn.working).toBeUndefined();
});

test("read-only reviews and clarifications stop without staging edits", async () => {
  const { turn, reply } = await runAgent("Review my survey", [
    { name: "inspectSurvey", input: {} },
    { name: "askUser", input: { question: "Which group?", choices: ["Students", "Teachers"] } },
  ]);
  expect(turn.tools.editSurvey).toBeUndefined();
  expect(turn.tools.createSurvey).toBeUndefined();
  expect(turn.tools.testSurvey).toBeDefined();
  expect(reply).toBe("Which group?");
  expect(turn.clarification?.choices).toEqual(["Students", "Teachers"]);
  expect(turn.proposal).toBeUndefined();
});

test("an incomplete multi-step run cannot expose a partial proposal", async () => {
  const { turn, reply } = await runAgent("Change the title and add a question", [
    { name: "editSurvey", input: { surveyId: "current", title: "Dance", continueEditing: true } },
    "Finished!",
  ]);
  expect(reply).toContain("did not finish");
  expect(turn.proposal).toBeUndefined();
});

test("parallel proposals cannot race to replace the survey", async () => {
  const messages = [{ role: "user" as const, content: "Add two questions" }];
  const turn = assistantTurn({} as Database, "local", { current: draft, messages }, true);
  let count = 0;
  const ai = assistant({ SARVAM_MODELS_API_KEY: "stub", BOLI_AI_USER_IDS: "local" }, async () => {
    if (count++) return completion("Please clarify.");
    const tool_calls = ["A", "B"].map((title) => ({
      id: title,
      type: "function",
      function: { name: "editSurvey", arguments: JSON.stringify({ surveyId: "current", title }) },
    }));
    return Response.json({
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: null, tool_calls },
          finish_reason: "tool_calls",
        },
      ],
    });
  });
  await ai?.chat(messages, new AbortController().signal, turn);
  expect(count).toBe(2);
  expect(turn.proposal).toBeUndefined();
});

test("JSON-only revisions keep hidden constants on the server and preserve the rest of the draft", async () => {
  const current = formSchema.parse({
    ...draft,
    fields: [
      ...draft.fields,
      { id: "tracking", text: "Internal", kind: "hidden", defaultValue: "private-sentinel" },
      {
        id: "comment",
        text: "More?",
        kind: "long",
        rules: [{ source: "tracking", op: "equals", value: "private-sentinel" }],
      },
    ],
  });
  for (const env of [{ BOLI_AI_API_KEY: "test" }, { SARVAM_MODELS_API_KEY: "test" }]) {
    const client = assistant({ ...env, BOLI_AI_USER_IDS: "local" }, async (_, init) => {
      const request = String(init?.body);
      expect(request).not.toContain("private-sentinel");
      expect(request).toContain("selectedQuestionId");
      const text = JSON.stringify({ fields: [{ id: "comment", text: "Any suggestions?" }] });
      return env.SARVAM_MODELS_API_KEY
        ? completion(text)
        : Response.json({
            output: [{ type: "message", content: [{ type: "output_text", text }] }],
          });
    });
    const proposal = await client?.propose("local", {
      current,
      prompt: "Reword this question",
      selectedQuestionId: "comment",
    });
    expect(proposal?.fields[2]?.defaultValue).toBe("private-sentinel");
    const last = current.fields.at(-1);
    if (!last) throw new Error("Missing test question.");
    expect(proposal?.fields.at(-1)).toEqual({ ...last, text: "Any suggestions?" });
  }
});

test("the activity protocol sends tool names and one validated result without arguments or working drafts", async () => {
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
  } as unknown as Database;
  const auth = {
    api: { getSession: async () => ({ user: { id: "local" } }) },
  } as unknown as Parameters<typeof surveys>[1];
  const steps: Step[] = [
    {
      name: "createSurvey",
      input: { ...draft, title: "temporary-sentinel", continueEditing: true },
    },
    { name: "editSurvey", input: { surveyId: "current", title: "Ready" } },
  ];
  const ai = assistant({ SARVAM_MODELS_API_KEY: "stub", BOLI_AI_USER_IDS: "local" }, async () =>
    completion(steps.shift() ?? "unexpected"),
  );
  const origin = "http://localhost:5173";
  const response = await surveys(db, auth, origin, undefined, undefined, ai).request(
    "/workspace/assist/chat",
    {
      method: "POST",
      headers: { "X-Boli-Stream": "activity", Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        page: "Builder",
        current: { title: "", language: "English", fields: [] },
        messages: [{ role: "user", content: "Build me a survey" }],
      }),
    },
  );
  expect(response.headers.get("content-type")).toContain("application/x-ndjson");
  const text = await response.text();
  expect(text).not.toContain("temporary-sentinel");
  const events = text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(events).toEqual([
    { tool: "createSurvey" },
    { tool: "editSurvey" },
    { result: expect.objectContaining({ proposal: { draft: { ...draft, title: "Ready" } } }) },
  ]);
});

test("editing an English survey in Telugu retries Kannada additions in the source language", async () => {
  const add = (text: string) => ({
    name: "editSurvey",
    input: { surveyId: "current", fields: [{ id: "name", kind: "text", text }] },
  });
  const { turn, requests } = await runAgent("Add a name question in Telgu", [
    add("ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರೇನು?"),
    add("What is your full name?"),
  ]);
  expect(JSON.stringify(requests[1]?.messages)).toContain("Write question 3");
  expect(turn.proposal?.draft.language).toBe("English");
  expect(turn.proposal?.draft.fields.slice(0, 2)).toEqual(draft.fields);
  expect(turn.proposal?.draft.fields[2]?.text).toBe("What is your full name?");
});

test("a blank survey can start in Telugu and rejects Kannada mislabeled as Telugu", async () => {
  async function generate(text: string) {
    const client = assistant(
      { SARVAM_MODELS_API_KEY: "test", BOLI_AI_USER_IDS: "local" },
      async () =>
        completion(
          JSON.stringify({
            title: "పరిచయం",
            language: "Telugu",
            fields: [{ id: "name", text, kind: "text" }],
          }),
        ),
    );
    return client?.propose("local", {
      current: { title: "", language: "English", fields: [] },
      prompt: "Ask for a name in Telugu",
    });
  }
  expect((await generate("మీ పూర్తి పేరు ఏమిటి?"))?.language).toBe("Telugu");
  await expect(generate("ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರೇನು?")).rejects.toThrow("Telugu");
});
