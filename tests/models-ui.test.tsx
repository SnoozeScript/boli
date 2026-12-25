import { expect, test } from "bun:test";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelDefaults, ModelEditor, modelRoot } from "../src/web/Models";

function render(initial: ComponentProps<typeof ModelEditor>["initial"]) {
  return renderToStaticMarkup(<ModelEditor initial={initial} close={() => {}} onSave={() => {}} />);
}

test("Token Factory starts with the DeepSeek API ID and requires a key before testing", () => {
  const html = render({ provider: "sarvam" });
  expect(html).toContain("Sarvam Token Factory");
  expect(html).toContain('value="DeepSeek V4.1 Flash 1214"');
  expect(html).toContain('value="deepseekv4.1-flash-1214"');
  expect(html).toMatch(/type="url"[^>]*readOnly[^>]*value="https:\/\/api\.sarvam\.ai\/v2"/);
  expect(html).toMatch(/type="password"[^>]*required[^>]*value=""/);
  expect(html).toMatch(/<button[^>]*disabled=""><svg.*?<\/svg>Test connection/);
  expect(html).toContain("may incur charges");
});

test("custom endpoints support discovery and manual entry without inheriting Sarvam settings", () => {
  const html = render({ provider: "custom" });
  expect(html).toContain("Load models");
  expect(html).toContain("Model ID");
  expect(html).not.toContain("api.sarvam.ai");
  expect(html).not.toContain("deepseekv4");
  expect(html).not.toContain("readOnly");
  expect(html).toMatch(/<button[^>]*disabled="">Save model/);
});

const saved = {
  id: "first",
  provider: "custom" as const,
  baseUrl: "https://models.example.com/v1",
  name: "Form writer",
  model: "writing-2",
  active: true,
  speech: false,
};

test("saved models allow retesting or editing with the stored key kept off the page", () => {
  const html = render({ provider: "custom", existing: saved });
  expect(html).toContain('value="Form writer"');
  expect(html).toContain('value="writing-2"');
  expect(html).toContain("Leave blank to keep the saved key");
  expect(html).toContain("Save as a new model with the same key");
  expect(html).toMatch(/type="password"[^>]*value=""/);
  expect(html).not.toMatch(/type="password"[^>]*required/);
  expect(html).not.toContain('disabled=""');
  expect(html).toContain("Save changes");
});

test("assistant and speech defaults can use different profiles and only Sarvam keys handle speech", () => {
  const sarvam = {
    ...saved,
    provider: "sarvam" as const,
    baseUrl: "https://api.sarvam.ai/v2",
    id: "second",
    name: "Fieldwork",
    model: "deepseekv4.1-flash-1214",
    active: false,
    speech: true,
  };
  const html = renderToStaticMarkup(
    <ModelDefaults
      directory={{
        models: [saved, sarvam],
        available: true,
        speechDefault: true,
        defaultName: "Default chat",
      }}
      busy={false}
      change={() => {}}
    />,
  );
  const [chat, speech] = html.split("</select>");
  expect(chat).toContain("Boli default · Default chat");
  expect(chat).toContain('value="first" selected=""');
  expect(chat).toContain('value="second"');
  expect(speech).toContain("Boli default · Sarvam");
  expect(speech).toContain('value="second" selected=""');
  expect(speech).not.toContain('value="first"');
});

test("without a Sarvam key the voice selector is disabled and prompts to add one", () => {
  const html = renderToStaticMarkup(
    <ModelDefaults
      directory={{ models: [saved], available: true, speechDefault: false }}
      busy={false}
      change={() => {}}
    />,
  );
  expect(html).toContain("Add a Sarvam model");
  expect(html).toContain('aria-label="Voice and translation key" disabled=""');
  expect(html).toContain('value="" selected="">Off');
});

test("custom URLs accept a pasted chat endpoint but reject credentials, queries and HTTP", () => {
  expect(modelRoot(" https://models.example.com/v1/chat/completions/ ")).toBe(saved.baseUrl);
  expect(modelRoot(`${saved.baseUrl}/`)).toBe(saved.baseUrl);
  for (const baseUrl of [
    "http://models.example.com",
    "https://name@models.example.com",
    `${saved.baseUrl}?q=x`,
  ]) {
    const html = render({ provider: "custom", existing: { ...saved, baseUrl } });
    expect(html).toContain('aria-invalid="true"');
    expect(html).toMatch(/<button[^>]*disabled="">Save changes/);
  }
});
