import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Workspace } from "../src/shared";
import { Dashboard } from "../src/web/Dashboard";
import { example } from "../src/web/example";
import { ResponseRow } from "../src/web/ResponsesPage";

function render(workspace: Workspace, page = "#dashboard") {
  return renderToStaticMarkup(
    <Dashboard page={page} workspace={workspace} busy={false} refresh={() => {}} />,
  );
}

test("an empty dashboard starts from a blank survey without templates", () => {
  const html = render({ surveys: [], calls: [], live: false });
  expect(html).toContain('href="#studio"');
  expect(html).not.toContain("template");
  expect(html).toContain("No surveys yet");
  expect(html).not.toContain("Recent calls");
  expect(render({ surveys: [], calls: [], live: false }, "#calls")).toContain("No calls yet");
  expect(html).not.toContain("Search surveys");
});

test("the dashboard links surveys and pairs each response with its original questions", () => {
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
  expect(html).toContain(survey.questions[0] ?? "Missing Hindi question");
  expect(html).toContain("हैंडपंप");
  expect(html).toContain("No answers recorded.");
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
  const html = renderToStaticMarkup(
    <ResponseRow
      survey={survey}
      item={{
        id: "response",
        surveyId: "survey",
        mode: "practice",
        answers: ["Pump", null, "Service"],
        createdAt: new Date().toISOString(),
        finishedAt: null,
      }}
    />,
  );
  expect(html).toContain("Test run");
  expect(html).toContain("2 answers");
  expect(html).toContain("No answer recorded");
  expect(html).toContain("Pump");
  expect(html).toContain("Service");
  expect(html).toContain("Q3");
});
