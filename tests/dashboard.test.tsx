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
import { renderToStaticMarkup } from "react-dom/server";
import { blank, toForm } from "../src/builder";
import { surveyVersion, type Workspace } from "../src/shared";
import { AgentSetup } from "../src/web/builder/AgentSetup";
import { CallViewer, historyCallId } from "../src/web/CallDetailsPage";
import { Dashboard } from "../src/web/Dashboard";
import { CallResult, DirectCall, prepareCall } from "../src/web/DirectCall";
import { DispatchPanel } from "../src/web/DispatchPanel";
import { example } from "../src/web/example";
import {
  EmptyResponses,
  ResponseRow,
  ResponsesPage,
  responseRoute,
  TestRunDetails,
} from "../src/web/ResponsesPage";
import { StartSurvey } from "../src/web/Sidebar";
import { StudioLoader } from "../src/web/StudioLoader";
import { surveyCallStats } from "../src/web/SurveyCallStats";

const passive = {
  request: async (): Promise<never> => {
    throw new Error("No requests during render");
  },
  onUpdate: () => {},
  close: () => {},
};

function render(workspace: Workspace, page = "#dashboard") {
  return renderToStaticMarkup(
    <Dashboard page={page} workspace={workspace} busy={false} refresh={() => {}} {...passive} />,
  );
}

test("an empty dashboard starts from a blank survey without templates", () => {
  const html = render({ surveys: [], calls: [], live: false });
  expect(html).toContain('href="#studio"');
  expect(html).not.toContain("template");
  expect(html).toContain("Create your first survey");
  expect(html).toContain('href="#voice"');
  expect(html).toContain("Connect Sarvam Voice Agents");
  expect(html).not.toContain("Recent calls");
  const history = render({ surveys: [], calls: [], live: false }, "#calls");
  expect(history).toContain("No calls yet");
  expect(history).not.toContain("Schedule calls");
  expect(html).not.toContain("Search surveys");
});

test("survey setup can open a blank draft and labels each value that carries into the builder", () => {
  const html = renderToStaticMarkup(
    <StartSurvey.Provider value={() => {}}>
      <Dashboard
        page="#dashboard"
        workspace={{ surveys: [], calls: [], live: false }}
        busy={false}
        refresh={() => {}}
        {...passive}
      />
    </StartSurvey.Provider>,
  );
  expect(html).toMatch(/Survey name<input[^>]*maxLength="100"/i);
  expect(html).toContain('aria-label="Survey language"');
  expect(html).toMatch(/First question<textarea[^>]*maxLength="400"/i);
  expect(html).toMatch(/<button[^>]*type="submit">Open builder/);
  expect(html).toContain("Blank survey");
  expect(html).not.toContain("survey-overview");
});

test("the builder announces loading once and exposes no inactive buttons", () => {
  const html = renderToStaticMarkup(<StudioLoader />);
  expect(html.match(/role="status"/g)).toHaveLength(1);
  expect(html).toContain("Opening builder");
  expect(html).not.toContain("<button");
});

test("one saved survey keeps creation and counts available without an empty calls panel", () => {
  const survey = {
    id: "hackathon",
    title: "Hackathon",
    language: "English" as const,
    questions: ["How was it?"],
  };
  const data = { surveys: [survey], calls: [], live: false };
  const html = render(data);
  expect(html).toContain('aria-label="First survey question"');
  expect(html).toContain('aria-label="Survey language"');
  expect(html).toContain('id="survey-overview"');
  expect(html).toContain('aria-label="Refresh overview"');
  expect(html).not.toContain('popover="auto"');
  expect(html).toContain("Saved surveys<strong>1</strong>");
  expect(html).toContain("Recent responses<strong>0</strong>");
  expect(html).toContain('<table aria-labelledby="survey-list-title">');
  expect(html).toContain('<th scope="col">Language</th>');
  expect(html).toContain('<th scope="row"><a href="#studio/hackathon"');
  expect(html).toContain('aria-label="Hackathon, English, 1 question"');
  expect(html).not.toContain("Recent calls");
  expect(render(data, "#surveys")).not.toContain("First survey question");
  expect(render(data, "#calls")).toContain("No calls yet");
  expect(render(data, "#calls")).toContain("Schedule calls");
  expect(render({ ...data, live: true }, "#calls")).toContain("Schedule calls");
  const translationOnly = render({ ...data, assistant: "Sarvam" }, "#calls");
  expect(translationOnly).toContain("Schedule calls");
  expect(translationOnly).not.toContain("Schedule paid calls");
});

test("delete is available beside each saved survey and the last survey can be restored", () => {
  const survey = { ...example("English"), id: "sample", translations: [toForm(example("Hindi"))] };
  const data = { surveys: [survey], calls: [], live: false };
  for (const live of [true, false]) {
    for (const page of ["#dashboard", "#surveys"]) {
      const html = render({ ...data, live }, page);
      expect(html).toContain(`aria-label="Edit ${survey.title}"`);
      expect(html).toContain(`aria-label="Delete survey ${survey.title}"`);
      expect(html).not.toContain("Restore ");
    }
  }
  expect(render(data, "#calls")).not.toContain("Delete survey");
  const deleted = { ...survey, deletedAt: "2026-12-27T12:00:00Z" };
  const after = { surveys: [], calls: [], deletedSurveys: [deleted], live: true };
  expect(render(after, "#surveys")).not.toContain(survey.title);
  expect(render(data, "#trash")).toContain("Trash is empty.");
  const list = render(after, "#trash");
  expect(list).toContain(`aria-label="Delete permanently ${survey.title}"`);
  expect(list).toContain('id="trash-title">Trash <span class="survey-total">1</span>');
  expect(list).toContain('aria-labelledby="trash-title"');
  expect(list).toContain(`dateTime="${deleted.deletedAt}"`);
  expect(list).toContain("English · Hindi");
  expect(list).toContain(`aria-label="Restore ${survey.title}"`);
  expect(list).not.toContain("Delete survey");
  expect(list).not.toContain('href="#studio/sample"');
  expect(list).not.toContain("Call with");
  expect(render(after, "#calls")).not.toContain("Schedule calls");
  expect(render(after)).not.toContain(survey.title);
});

test("history links to translated call details without exposing answers or linking to trash", () => {
  const translation = toForm({ title: "अनुभव", language: "Hindi", questions: ["कैसा था?"] });
  const survey = {
    ...example("English"),
    id: "sample",
    translations: [translation],
    deletedAt: "2026-12-27T12:00:00Z",
  };
  const call = {
    id: "response",
    surveyId: survey.id,
    surveyLanguage: "Hindi" as const,
    createdAt: "2026-12-02T04:30:00Z",
    mode: "phone" as const,
    status: "connected",
    answers: ["अच्छा"],
    finishedAt: null,
    campaignName: null,
  };
  const version = surveyVersion(survey, "Hindi");
  if (!version) throw new Error("Missing translated survey");
  const phone = renderToStaticMarkup(<ResponseRow survey={version} item={call} />);
  expect(phone).toContain(translation.title);
  expect(phone).not.toContain("अच्छा");
  expect(phone).not.toContain('href="#studio/sample"');
  const history = render(
    { surveys: [], deletedSurveys: [survey], calls: [call], live: true },
    "#calls",
  );
  expect(history).toContain(translation.title);
  expect(history).toContain('href="#calls/response"');
  expect(history).not.toContain("अच्छा");
  expect(history).not.toContain('href="#studio/sample"');
  const practice = renderToStaticMarkup(
    <TestRunDetails survey={version} item={{ ...call, mode: "practice" }} />,
  );
  expect(practice).toContain(translation.title);
  expect(practice).toContain("कैसा था?");
  expect(practice).toContain("अच्छा");
  expect(practice).not.toContain('href="#studio/sample"');
});

test("the full list offers sorting and the same starter as the dashboard when empty", () => {
  const data = { surveys: [{ ...example("English"), id: "sample" }], calls: [], live: false };
  const full = render(data, "#surveys");
  expect(full).toContain('class="survey-total">1');
  expect(full).toContain('aria-label="Sort surveys"');
  expect(full).toContain('<button type="button">Questions');
  expect(render(data)).not.toContain('<button type="button">Questions');
  const empty = render({ ...data, surveys: [] }, "#surveys");
  expect(empty).toContain("Create your first survey");
  expect(empty).toContain("Open builder");
  expect(empty).not.toContain("<table");
});

test("call lists hide answers and test run details show public answers only", () => {
  const fields = [
    { ...blank("Opt in"), participation: true as const },
    { ...blank("Internal"), kind: "hidden" as const },
    { ...blank("Read this"), kind: "note" as const },
    blank("Score"),
    { ...blank("Double"), kind: "calculate" as const },
  ];
  const survey = {
    id: "sample",
    title: "Visit",
    language: "English" as const,
    fields,
    questions: fields.map((f) => f.text),
  };
  const item = {
    id: "call",
    surveyId: survey.id,
    createdAt: "2026-12-01T05:00:00Z",
    mode: "phone" as const,
    status: "connected",
    answers: ["private consent", "private value", "private note", "five", "ten"],
    finishedAt: null,
    campaignName: null,
  };
  const workspace = { surveys: [survey, { ...survey, id: "other" }], calls: [item], live: false };
  const history = render(workspace, "#calls");
  const phone = renderToStaticMarkup(<ResponseRow survey={survey} item={item} />);
  expect(phone).not.toContain("private");
  expect(phone).not.toContain("five");
  expect(phone).toContain("1 answer");
  expect(history).toContain('aria-label="Filter by survey"');
  for (const html of [history, render(workspace)]) {
    expect(html).toContain('class="call-entry" href="#calls/call"');
    expect(html).not.toContain('class="response-detail"');
    expect(html).not.toMatch(/class="call-entry"[^>]*>\s*<svg/);
    expect(html).not.toContain("private");
    expect(html).not.toContain("five");
    expect(html).not.toContain("(calculated)");
  }
  const practice = renderToStaticMarkup(
    <TestRunDetails survey={survey} item={{ ...item, mode: "practice" }} />,
  );
  expect(practice).not.toContain("private");
  expect(practice).not.toContain("Internal");
  expect(practice).toContain("five");
  expect(practice).toContain("(calculated)");
  expect(practice).toContain("ten");
});

test("only live accounts can open a paid call from dashboard or surveys", () => {
  const survey = { ...example("Hindi"), id: "water" };
  const data = { surveys: [survey], calls: [], live: true };
  for (const page of ["#dashboard", "#surveys"]) {
    const html = render(data, page);
    expect(html).toContain(`aria-label="Call with ${survey.title} in Hindi"`);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain("Place paid call");
    expect(render({ ...data, live: false }, page)).not.toContain("Call with");
  }
  expect(render(data, "#calls")).not.toContain("Call with");
  const form = renderToStaticMarkup(<DirectCall survey={survey} {...passive} />);
  expect(form).toContain('aria-labelledby="dialog-heading"');
  expect(form).toContain('type="tel"');
  expect(form).toContain("Single call");
  expect(form).toContain("Schedule bulk calls");
  expect(form.indexOf("Single call")).toBeLessThan(form.indexOf("Starting language"));
  expect(form).toContain('type="checkbox" required=""');
  expect(form).toContain("Call charges apply");
  expect(form).toContain('data-value="auto"');
  expect(form).toMatch(/type="submit"[^>]*disabled=""/);
  expect(form).toContain("Place paid call");
});

test("single-number review keeps the saved language and never offers a paid call in preview", () => {
  const survey = { ...example("English"), id: "library", translations: [toForm(example("Hindi"))] };
  const props = {
    ...passive,
    survey,
    initialPhone: "+12025550101",
    initialLanguage: "Hindi" as const,
  };
  const preview = renderToStaticMarkup(<DirectCall {...props} previewOnly />);
  expect(preview).toContain(props.initialPhone);
  expect(preview).not.toContain("Schedule bulk calls");
  expect(preview).toContain("Phone calls are disabled for this account.");
  expect(preview).toContain("Connect Sarvam Voice Agents");
  expect(preview).not.toContain("Place paid call");
  const review = renderToStaticMarkup(<DirectCall {...props} initialMode="Hindi" />);
  expect(review).toContain('data-value="Hindi"');
  expect(review).toContain('value="+12025550101"');
  expect(review).toMatch(/type="submit"[^>]*disabled=""/);
});

test("new accounts can start voice setup from empty call history", () => {
  const html = render({ surveys: [], calls: [], live: false }, "#calls");
  expect(html).toContain('href="/#voice"');
  expect(html).toContain("Connect Sarvam Voice Agents");
  expect(html).not.toContain("Place paid call");
});

test("review and agent settings distinguish a paused line from an unlinked account", () => {
  const survey = { ...example("English"), id: "water" };
  for (const [callPause, message] of [
    ["account", "Your agent is connected. Paid calls are off."],
    ["deployment", "Your agent is connected. The host has turned off paid calls."],
    ["managed", "Your host manages this agent. Paid calls are off."],
  ] as const) {
    for (const html of [
      renderToStaticMarkup(
        <DirectCall {...passive} survey={survey} previewOnly callPause={callPause} />,
      ),
      renderToStaticMarkup(<AgentSetup live={false} callPause={callPause} close={() => {}} />),
      render({ surveys: [survey], calls: [], live: false, callPause }, "#calls"),
    ]) {
      expect(html).toContain(message);
      expect(html).toContain("Voice Agents settings");
      expect(html).not.toContain("Connect Sarvam Voice Agents");
      expect(html).not.toContain("Place paid call");
    }
  }
});

test("incompatible language or device fields explain the issue and cannot dial", () => {
  const survey = { ...example("English"), id: "water" };
  const device = { ...blank(), kind: "image" as const };
  for (const blocked of [
    { ...survey, language: "Urdu" as const },
    { ...survey, fields: [device] },
  ]) {
    const html = renderToStaticMarkup(<DirectCall survey={blocked} {...passive} />);
    expect(html).toContain(blocked.language === "Urdu" ? "supported language" : "device inputs");
    expect(html).toContain('href="#studio/water"');
    expect(html).not.toContain("Place paid call");
    expect(prepareCall(blocked, passive.request).submit("+15550100123", true)).toBeUndefined();
  }
});

test("a single confirmed call is submitted once and monitored with GET by exact id", async () => {
  const survey = { ...example("English"), id: "water" };
  const history = {
    mode: "phone" as const,
    surveyId: survey.id,
    createdAt: new Date().toISOString(),
    status: "connected",
    answers: ["Other response"],
  };
  const requests: string[] = [];
  let id = "";
  const agent = { phone: "+12025550100", binding: "reviewed", version: 5 };
  const attempt = prepareCall(
    survey,
    async <T,>(path: string, body?: unknown) => {
      requests.push(path);
      if (body) {
        id = (body as { id: string }).id;
        expect(body).toEqual({
          id,
          mode: "phone",
          language: "English",
          agentBinding: agent.binding,
          phone: "+15550100123",
          consent: true,
        });
        return { id } as T;
      }
      return { ...history, id, answers: ["Yes", null, null] } as T;
    },
    agent,
  );
  expect(attempt.submit("555", true)).toBeUndefined();
  expect(attempt.submit("+15550100123", false)).toBeUndefined();
  expect(requests).toHaveLength(0);
  const once = attempt.submit("+15550100123", true);
  expect(attempt.submit("+15550100123", true)).toBeUndefined();
  expect(await once).toBe("submitted");
  const { call } = await attempt.check(new AbortController().signal);
  expect(requests).toEqual(["surveys/water/calls", `calls/${id}`]);
  expect(call?.id).toBe(id);
  const html = renderToStaticMarkup(<CallResult survey={survey} call={call} status="connected" />);
  expect(html).toContain("Answers saved");
  expect(html).toContain(survey.questions[0] ?? "");
  expect(html).toContain("Yes");
  expect(html).not.toContain("Other response");
});

test("an ambiguous delivery never resubmits and cannot pick up another response", async () => {
  const survey = { ...example("English"), id: "water" };
  let posts = 0;
  const attempt = prepareCall(survey, async <T,>(_path: string, body?: unknown) => {
    if (body) {
      posts++;
      throw new Error("Connection closed");
    }
    return { id: "different", surveyId: survey.id, mode: "phone" } as T;
  });
  expect(await attempt.submit("+15550100123", true)).toBe("unknown");
  expect(attempt.submit("+15550100123", true)).toBeUndefined();
  const { call } = await attempt.check(new AbortController().signal);
  expect(call).toBeUndefined();
  expect(posts).toBe(1);
  const html = renderToStaticMarkup(<CallResult survey={survey} status="unknown" />);
  expect(html).toContain("Check Sarvam before dialing again");
});

test("a rejected call is distinct from an ambiguous delivery", async () => {
  const survey = { ...example("English"), id: "water" };
  const attempt = prepareCall(survey, async () => {
    throw Object.assign(new Error("Phone calls are disabled"), { status: 503 });
  });
  expect(await attempt.submit("+15550100123", true)).toBe("disabled");
  expect(attempt.submit("+15550100123", true)).toBeUndefined();
});

test("connected calls without a spoken answer do not claim that responses were saved", () => {
  const survey = {
    ...example("English"),
    id: "water",
    fields: [
      { ...blank(), kind: "calculate" as const },
      { ...blank(), kind: "hidden" as const },
      blank(),
    ],
  };
  const call = {
    id: "unanswered",
    surveyId: survey.id,
    mode: "phone" as const,
    status: "connected",
    createdAt: new Date().toISOString(),
    answers: ["7", "private", " "],
  };
  const html = renderToStaticMarkup(<CallResult survey={survey} call={call} status="connected" />);
  expect(html).toContain("Connected · No answers recorded");
  expect(html).not.toContain("private");
  expect(html).not.toContain("Answers saved");
});

test("the dashboard links surveys and individual calls without embedding answers", () => {
  const survey = { ...example("Hindi"), id: "water" };
  const call = {
    surveyId: survey.id,
    mode: "phone" as const,
    status: "connected",
    createdAt: new Date().toISOString(),
  };
  const html = render({
    surveys: [survey, { ...example("English"), id: "other" }],
    calls: [
      { ...call, id: "one", answers: ["हैंडपंप", null, null] },
      { ...call, id: "two", answers: [null, null, null] },
      { ...call, id: "three", answers: null, status: "no_answer" },
    ],
    live: true,
  });
  expect(html).toContain('href="#studio/water"');
  expect(html).toContain("Search surveys");
  expect(html).toContain("Recent responses<strong>1</strong>");
  expect(html).toContain('id="responses-water">1');
  expect(html).toContain('id="responses-other">0');
  expect(html).toContain('href="#calls/one"');
  expect(html).not.toContain("हैंडपंप");
  expect(html).toContain('href="#calls/three"');
  expect(html).not.toContain(example("English").questions[0] ?? "");
});

test("overview limits recent surveys and links to the full list, history stays separate", () => {
  const workspace = {
    surveys: Array.from({ length: 6 }, (_, i) => ({ ...example("English"), id: String(i) })),
    calls: [],
    live: false,
  };
  const overview = render(workspace);
  expect(overview).toContain("View all surveys");
  expect(overview).not.toContain("#studio/5");
  const surveys = render(workspace, "#surveys");
  expect(surveys).toContain("#studio/5");
  expect(surveys).not.toContain("No calls yet");
  expect(render(workspace, "#calls")).not.toContain("Search surveys");
});

test("responses show the original questions, blank slots and the source of the answers", () => {
  const survey = { ...example("English"), id: "survey" };
  const item = {
    id: crypto.randomUUID(),
    surveyId: survey.id,
    mode: "practice" as const,
    campaignName: null,
    answers: ["Pump", null, "Service"],
    createdAt: new Date().toISOString(),
    finishedAt: null,
  };
  const row = renderToStaticMarkup(<ResponseRow survey={survey} item={item} />);
  expect(row).toContain("Test run");
  expect(row).toContain("2 answers");
  expect(row).not.toContain("Pump");
  expect(row).not.toContain("<details");
  expect(row).not.toContain("<svg");
  expect(row).toContain(`href="#responses/tests/${item.id}"`);
  expect(responseRoute(`#responses/tests/${item.id}`)).toEqual({ tests: true, testRunId: item.id });
  expect(responseRoute("#responses/tests/invalid")).toBeUndefined();
  const html = renderToStaticMarkup(<TestRunDetails survey={survey} item={item} />);
  expect(html).toContain("No answer recorded");
  expect(html).toContain("Pump");
  expect(html).toContain("Service");
  expect(html).toContain("Q3");
  expect(html).not.toContain("#responses/campaign/");
});

test("a campaign response links to matching results and offers a way out of the filter", () => {
  const survey = { ...example("English"), id: "survey" };
  const campaignId = crypto.randomUUID();
  const hash = `#responses/campaign/${campaignId}`;
  const item = {
    id: "response",
    surveyId: survey.id,
    mode: "phone" as const,
    campaignId,
    campaignName: "North district",
    answers: ["Pump", null, null],
    createdAt: new Date().toISOString(),
    finishedAt: null,
  };
  const row = renderToStaticMarkup(<ResponseRow survey={survey} item={item} />);
  expect(row).toContain("North district");
  expect(row).toContain("Open call");
  expect(row).not.toContain("Pump");
  expect(row).toContain(`href="${hash}"`);
  expect(renderToStaticMarkup(<ResponseRow survey={survey} item={item} filtered />)).not.toContain(
    hash,
  );
  const route = responseRoute(hash);
  expect(route).toEqual({ tests: false, campaignId });
  if (!route) throw new Error("Missing campaign route");
  const page = renderToStaticMarkup(
    <ResponsesPage
      {...route}
      surveys={[survey]}
      request={async () => {
        throw new Error("Unexpected request");
      }}
    />,
  );
  expect(page).toContain('href="#responses/tests"');
  expect(page).toContain("Clear campaign filter");
  expect(page).not.toContain("Filter by survey");
  expect(responseRoute("#responses")).toEqual({ tests: false });
  expect(responseRoute("#responses/tests")).toEqual({ tests: true });
  expect(responseRoute(`#studio/${survey.id}`)).toBeUndefined();
  const empty = renderToStaticMarkup(<EmptyResponses tests={false} campaign survey={survey} />);
  expect(empty).toContain("No campaign responses yet");
  expect(empty).toContain(survey.title);
  expect(empty).toContain('href="#studio/survey"');
});
test("captured review responses count separately from empty connected calls and open by ID", () => {
  const survey = { ...example("English"), id: "review" };
  const call = {
    id: crypto.randomUUID(),
    mode: "phone" as const,
    status: "connected",
    surveyId: survey.id,
    createdAt: new Date().toISOString(),
    answers: null,
    quality: "review",
    capturedCount: 3,
  };
  const html = render({
    surveys: [survey],
    calls: [call, { ...call, id: "empty", capturedCount: 0 }],
    live: true,
  });
  expect(html).toContain("Needs review · 1");
  expect(html).toContain('id="responses-review">1');
  for (const list of [
    html,
    renderToStaticMarkup(
      <ResponseRow survey={survey} item={{ ...call, finishedAt: null, campaignName: null }} />,
    ),
  ]) {
    if (list === html) expect(list).toContain(`class="call-entry" href="#calls/${call.id}"`);
    else {
      expect(list).not.toContain("<details");
      expect(list).toContain("Open call");
      expect(list).toContain("Needs review");
      expect(list).toContain(`class="call-open" href="#responses/call/${call.id}"`);
    }
    expect(list).not.toContain('class="call-drawer"');
  }
  expect(responseRoute(`#responses/call/${call.id}`)).toEqual({ tests: false, callId: call.id });
  expect(responseRoute("#responses/call/invalid")).toBeUndefined();
});

test("history groups calls by survey and shows connection rates and review counts", () => {
  const survey = { ...example("English"), id: "one" };
  const call = {
    id: crypto.randomUUID(),
    surveyId: survey.id,
    mode: "phone" as const,
    createdAt: new Date().toISOString(),
    status: "connected",
    answers: null,
    quality: "review",
    capturedCount: 2,
  };
  const calls = [
    call,
    { ...call, id: "second", status: "failed" },
    { ...call, id: "third", surveyId: "other", status: "pending" },
  ];
  expect(surveyCallStats(calls)).toEqual([
    ["one", { total: 2, connected: 1 }],
    ["other", { total: 1, connected: 0 }],
  ]);
  const html = render(
    { surveys: [survey, { ...survey, id: "other" }], calls, live: true },
    "#calls",
  );
  expect(html).toContain("1 (50%)");
  expect(html).toContain("0 (0%)");
  expect(html).toContain('data-review="true">1');
  expect(historyCallId(`#calls/${call.id}`)).toBe(call.id);
  expect(historyCallId("#calls/limits")).toBeUndefined();
  expect(historyCallId("#calls/invalid")).toBeUndefined();
});
test("only the dedicated limits page shows the opt-out form", () => {
  const agent = { phone: "+911234567890", version: 1, binding: "test" };
  const html = render({ surveys: [], calls: [], live: true, liveAgent: agent }, "#calls");
  expect(html).toContain('href="#calls/limits"');
  expect(html).not.toContain("Number to block");
  const page = renderToStaticMarkup(
    <DispatchPanel agent={agent} request={passive.request} manage />,
  );
  expect(page).toContain("Number to block");
  expect(page).not.toContain("<details");
});

test("call history loads playback with a link to the same call in Responses", () => {
  const id = crypto.randomUUID();
  const props = { id, surveys: [], request: passive.request, onConfirmed: () => {} };
  const history = renderToStaticMarkup(<CallViewer {...props} fromHistory />);
  expect(history).toContain('href="#calls"');
  expect(history).toContain(`href="#responses/call/${id}"`);
  expect(history).toContain('class="call-loader"');
  expect(history).toContain('role="status"');
  const response = renderToStaticMarkup(<CallViewer {...props} />);
  expect(response).toContain('href="#responses"');
  expect(response).not.toContain("View responses");
});
