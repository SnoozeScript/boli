import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Workspace } from "../src/shared";
import { Dashboard } from "../src/web/Dashboard";
import { example } from "../src/web/example";

function render(workspace: Workspace) {
  return renderToStaticMarkup(
    <Dashboard name="Sam" workspace={workspace} busy={false} refresh={() => {}} />,
  );
}

test("an empty dashboard offers a blank survey and a template without example responses", () => {
  const html = render({ surveys: [], calls: [], live: false });
  expect(html).toContain('href="#studio"');
  expect(html).toContain('href="#studio/template"');
  expect(html).toContain("No calls yet");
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
