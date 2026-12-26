import { expect, test } from "bun:test";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { assistantModel, modelSettings } from "../src/model-tasks";
import { ModelDefaults, ModelEditor, modelRoot, TaskPicker } from "../src/web/Models";

function render(initial: ComponentProps<typeof ModelEditor>["initial"]) {
  return renderToStaticMarkup(<ModelEditor initial={initial} close={() => {}} onSave={() => {}} />);
}

test("Token Factory starts with the DeepSeek API ID and requires a key before testing", () => {
  const html = render({ provider: "sarvam" });
  expect(html).toContain("Sarvam Token Factory");
  expect(html).toContain('class="plain">Load models');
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
  const [chat, speech] = html.split("</button>");
  expect(chat).toContain('data-value="first"');
  expect(chat).toContain("Form writer · writing-2 · models.example.com");
  expect(speech).toContain('data-value="second"');
  expect(speech).toContain("Fieldwork");
  expect(speech).not.toContain("Form writer");
  expect(html).not.toContain("<select");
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
  const speech = html.split("</button>")[1];
  expect(speech).toContain('aria-label="Voice and translation key"');
  expect(speech).toContain('disabled=""');
  expect(speech).toContain('data-value=""');
  expect(speech).toContain(">Off<");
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

test("the task picker keeps saved assignments alongside refreshed model IDs", () => {
  const second = {
    ...saved,
    id: "second",
    active: false,
    name: "Studio",
    model: "base",
    tasks: { chat: "saved-chat", draft: "draft-2" },
  };
  const models = [saved, second];
  const settings = modelSettings(models);
  expect(assistantModel(models, "auto")?.id).toBe(saved.id);
  expect(assistantModel(models, "chat")).toMatchObject({ id: "second", model: "saved-chat" });
  expect(assistantModel(models, "draft")?.model).toBe("draft-2");
  const html = renderToStaticMarkup(
    <TaskPicker
      task="chat"
      directory={{ models, available: true, speechDefault: false }}
      settings={settings}
      catalogs={{
        second: {
          models: ["base", "discovered", "discovered"],
          provisioned: ["base"],
          other: [{ id: "clef", label: "Decisions only" }],
        },
      }}
      close={() => {}}
      select={() => {}}
      load={() => {}}
    />,
  );
  expect(html).toContain('aria-label="Search models"');
  expect(html).toContain('aria-pressed="true">saved-chat');
  expect(html).toContain("Use default");
  expect(html).toContain("Load models");
  expect(html).toContain("Refresh");
  expect(html).toContain("Provisioned access");
  expect(html).toMatch(/disabled="" aria-pressed="false">clef<small>Decisions only/);
  expect(html.match(/discovered/g)).toHaveLength(1);
});
