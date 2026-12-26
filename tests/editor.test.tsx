import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { blank, formSchema, types } from "../src/builder";
import { Agent } from "../src/web/builder/Agent";
import { LogicEditor } from "../src/web/builder/Logic";
import { Panel } from "../src/web/builder/Panel";
import { FieldPicker, Question, withType } from "../src/web/builder/Question";
import { Translation } from "../src/web/builder/SurveyTools";

test("the field picker offers every type and clears incompatible settings", () => {
  const html = renderToStaticMarkup(<FieldPicker insert={() => {}} disabled={false} />);
  for (const label of Object.values(types)) expect(html).toContain(label);
  const field = blank("How often?");
  const single = withType(field, "single");
  expect(single.options).toEqual(["", ""]);
  const multiple = withType({ ...single, options: ["Daily", "Weekly"] }, "multiple");
  expect(multiple.options).toEqual(["Daily", "Weekly"]);
  const rating = withType(multiple, "rating");
  expect(rating.options).toEqual([]);
  expect(rating.max).toBe(5);
  const text = withType(rating, "text");
  expect(text.max).toBeUndefined();
  expect(text.id).toBe(field.id);
  expect(
    formSchema.safeParse({ language: "English", title: "Access", fields: [text] }).success,
  ).toBe(true);
});

test("outline mode keeps question order controls and identifies conditional questions", () => {
  const first = blank("Where do you live?");
  const second = {
    ...blank("Which neighborhood?"),
    rules: [{ source: first.id, op: "equals" as const, value: "Kochi" }],
  };
  const html = renderToStaticMarkup(
    <Question
      fields={[first, second]}
      index={1}
      outline
      focus={() => {}}
      change={() => {}}
      move={() => {}}
      duplicate={() => {}}
      remove={() => {}}
    />,
  );
  expect(html).toContain("Move question 2 up");
  expect(html).toContain("Edit question 2");
  expect(html).toContain("Which neighborhood?");
  expect(html).toContain("Conditional");
  expect(html).not.toContain("<textarea");
});

test("closed docks keep the field picker inert and avoid starting an inspector", () => {
  const props = { open: false, narrow: false, width: 320, close() {}, resize() {} };
  const fields = renderToStaticMarkup(
    <Panel {...props} side="left" label="Fields">
      <FieldPicker insert={() => {}} disabled={false} />
    </Panel>,
  );
  expect(fields).toContain("inert");
  expect(fields).toContain("Find a field");
  const inspector = renderToStaticMarkup(
    <Panel {...props} side="right" label="Inspector">
      <button type="button">Start test</button>
    </Panel>,
  );
  expect(inspector).toContain("inert");
  expect(inspector).not.toContain("Start test");
});

test("the test inspector stays inline and explains what blocks an incomplete draft", () => {
  const html = renderToStaticMarkup(
    <Panel
      side="right"
      label="Inspector"
      narrow={false}
      width={324}
      close={() => {}}
      resize={() => {}}
    >
      <Agent
        form={{ title: "", language: "English", fields: [blank()] }}
        sarvam={false}
        reason="Enter a survey name."
        setRun={() => {}}
        onStep={() => {}}
      />
    </Panel>,
  );
  expect(html).toContain("Resize Inspector");
  expect(html).toContain("Start voice test");
  expect(html).toContain("Test with text");
  expect(html).toContain("disabled");
  expect(html).toContain("Enter a survey name.");
  expect(html).not.toContain("<dialog");
  expect(html).not.toContain("Use Sarvam speech");
});
test("a fallback link can be retargeted, but cannot accidentally gain a condition", () => {
  const f = { ...blank("Finished?"), routes: [{ to: "@end", match: "all" as const, rules: [] }] };
  const html = renderToStaticMarkup(<LogicEditor field={f} fields={[f]} set={() => {}} />);
  expect(html).toContain("Destination");
  expect(html).toContain("End survey");
  expect(html).toContain("Otherwise");
  expect(html).not.toContain("Add condition");
  expect(html).toContain("Add check");
});

test("language changes on completed forms offer Sarvam review or require confirmation of manual wording", () => {
  const props = {
    form: { language: "English" as const, title: "Test", fields: [blank("First?")] },
    initialTarget: "Hindi" as const,
    close: () => {},
    apply: () => {},
    saveCopy: async () => "copy",
    manual: () => {},
  };
  const disabled = renderToStaticMarkup(<Translation {...props} enabled={false} />);
  expect(disabled).toContain("Sarvam translation is unavailable");
  expect(disabled).toContain("Already written in Hindi");
  expect(disabled).not.toContain("Translate survey");
  const ready = renderToStaticMarkup(<Translation {...props} enabled />);
  expect(ready).toContain("Translate survey");
  expect(ready).toContain("Translate to");
  expect(ready).not.toContain("Add languages");
  const multiple = renderToStaticMarkup(<Translation {...props} manual={undefined} enabled />);
  expect(multiple).toContain("Add languages");
  expect(multiple).toContain("Voice Agents");
  expect(multiple).toContain("Translation and transcription");
});
