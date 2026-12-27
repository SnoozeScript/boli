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
import { Tabs } from "@base-ui/react/tabs";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chatTarget } from "../src/assistant-history";
import {
  assistantModel,
  type ModelProfile,
  modelProviders,
  modelSettings,
} from "../src/model-tasks";
import { ConnectionCatalog } from "../src/web/ConnectionCatalog";
import {
  ConnectedProviders,
  ModelDefaults,
  ModelEditor,
  modelRoot,
  ProviderDetails,
  TaskPicker,
  TaskRows,
} from "../src/web/Models";

function render(initial: ComponentProps<typeof ModelEditor>["initial"]) {
  return renderToStaticMarkup(<ModelEditor initial={initial} close={() => {}} onSave={() => {}} />);
}

function renderProviders(models: ModelProfile[]) {
  return renderToStaticMarkup(
    <ConnectedProviders
      directory={{ models, available: true, speechDefault: false }}
      settings={modelSettings(models)}
      catalogs={{}}
      dirty={false}
      busy={false}
      load={() => {}}
      change={() => {}}
      edit={() => {}}
      remove={() => {}}
    />,
  );
}
test("empty accounts have one provider list and no preset cards", () => {
  const html = renderProviders([]);
  expect(html).toContain("Connected providers");
  expect(html).toContain("No providers connected yet.");
  expect(html).not.toMatch(/<button|Sarvam|Custom endpoint|Anthropic/);
});

test("new provider configs require an explicit display name and model ID", () => {
  for (const provider of modelProviders) {
    const html = render({ provider });
    expect(html).toContain("Provider config");
    expect(html).not.toMatch(/deepseek|Add model/i);
    expect(html).toMatch(/Display name<input[^>]*required[^>]*value=""/);
    expect(html).toMatch(/id="connection-model"[^>]*required[^>]*value=""/);
    expect(html).toMatch(/<button[^>]*disabled="">Save</);
  }
});

test("Sarvam supplies only the endpoint and requires a key before testing", () => {
  const html = render({ provider: "sarvam" });
  expect(html).toContain('class="dropdown-label">Sarvam</span>');
  expect(html).toContain('class="plain">Load models');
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

test("Anthropic accepts compatible endpoints and links to Messages documentation", () => {
  const html = render({ provider: "anthropic" });
  expect(html).toContain("Anthropic · Messages API");
  expect(html).toContain('value="https://api.anthropic.com/v1"');
  expect(html).toContain('href="https://platform.claude.com/docs/en/api/messages/create"');
  expect(html).not.toContain("readOnly");
  expect(html).not.toContain("/chat/completions");
  expect(modelRoot("https://api.anthropic.com/", "anthropic")).toBe("https://api.anthropic.com/v1");
  expect(modelRoot(" https://models.example.com/v1/messages/ ", "anthropic")).toBe(saved.baseUrl);
  expect(modelRoot("https://models.example.com/messages", "custom")).toBe(
    "https://models.example.com/messages",
  );
});
test("provider rows show only the provider and URL, with details scoped to its tasks", () => {
  const anthropic = {
    ...saved,
    id: "second",
    name: "Research",
    provider: "anthropic" as const,
    baseUrl: "https://api.anthropic.com/v1",
    model: "chat-model",
    tasks: { assistant: "chosen-model" },
  };
  const models = [{ ...saved, active: false, tasks: { draft: "other-draft" } }, anthropic];
  const list = renderProviders(models);
  expect(list.match(/aria-expanded="false"/g)).toHaveLength(2);
  expect(list).toContain("Anthropic");
  expect(list).toContain(anthropic.baseUrl);
  expect(list).toContain(saved.baseUrl);
  expect(list).not.toMatch(/Research|Form writer|chosen-model|chat-model|other-draft|writing-2/);
  const details = renderToStaticMarkup(
    <ProviderDetails
      profile={anthropic}
      directory={{ models, available: true, speechDefault: false }}
      settings={modelSettings(models)}
    />,
  );
  for (const text of ["Research", "chat-model", "chosen-model", "Auto, Chat", "API key", "Saved"])
    expect(details).toContain(text);
  expect(details).not.toMatch(/other-draft|Survey drafting|writing-2|Speech recognition/);
});

test("saved models allow retesting or editing with the stored key kept off the page", () => {
  const html = render({ provider: "custom", existing: saved });
  expect(html).toContain("Provider config");
  expect(html).toContain('value="Form writer"');
  expect(html).toContain('value="writing-2"');
  expect(html).toContain("Leave blank to keep the saved key");
  expect(html).toContain("Save as a new provider with the same key");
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
    name: "DeepSeek V4.1 Flash 1214",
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
  expect(chat).toContain('title="writing-2 · Custom endpoint · https://models.example.com/v1"');
  expect(chat).toContain('class="dropdown-label">writing-2</span>');
  expect(speech).toContain('data-value="second"');
  expect(speech).toContain('class="dropdown-label">Sarvam</span>');
  expect(speech).toContain('title="Sarvam · https://api.sarvam.ai/v2"');
  expect(speech).not.toMatch(/deepseek/i);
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

test("task previews follow unsaved defaults, show the provider and distinguish overrides", () => {
  const models = [
    saved,
    {
      ...saved,
      id: "second",
      name: "Other",
      model: "other",
      baseUrl: "https://other.example/v1",
      active: false,
    },
  ];
  const html = renderToStaticMarkup(
    <Tabs.Root defaultValue="tasks">
      <TaskRows
        directory={{ models, available: true, speechDefault: true }}
        settings={{
          ...modelSettings(models),
          active: "second",
          tasks: { chat: { id: saved.id, model: "manual-id" } },
        }}
        change={() => {}}
        pick={() => {}}
        busy={false}
      />
    </Tabs.Root>,
  );
  expect(html).toContain("Auto model, Assistant default · Custom endpoint · other.example");
  expect(html).toContain("Chat model, manual-id · Custom endpoint · models.example.com");
  expect(html).toContain("Response insights model, sarvam-105b · Boli default · api.sarvam.ai");
  expect(html).toContain('aria-label="Use default · Chat"');
  expect(html.match(/data-assigned="true"/g)).toHaveLength(1);
  expect(html.match(/class="model-default-label"/g)).toHaveLength(2);
});

test("task picker keeps draft-only IDs available and identifies the server endpoint", () => {
  const models = [{ ...saved, active: false }];
  const html = renderToStaticMarkup(
    <TaskPicker
      task="chat"
      directory={{
        models,
        available: true,
        speechDefault: false,
        defaultName: "Server profile",
        defaultConnection: {
          provider: "custom",
          baseUrl: "https://server.example/v1",
          model: "server-model",
        },
      }}
      settings={{
        ...modelSettings(models),
        tasks: { draft: { id: saved.id, model: "unlisted-v2" } },
      }}
      catalogs={{}}
      close={() => {}}
      select={() => {}}
      load={() => {}}
    />,
  );
  expect(html).toContain("server-model · server.example");
  expect(html).toContain("Enter the provider’s model ID");
  expect(html).toContain("unlisted-v2");
});

test("Sarvam catalogs keep the returned models separate from Boli voice and translation support", () => {
  const catalog = {
    models: ["sarvam-105b", "deepseekv4-pro"],
    provisioned: ["deepseekv4-pro"],
    other: [{ id: "clef", label: "Decisions only" }],
  };
  const html = renderToStaticMarkup(
    <ConnectionCatalog
      provider="sarvam"
      connection="Sarvam · https://api.sarvam.ai/v2"
      catalog={catalog}
      selected="sarvam-105b"
      onSelect={() => {}}
    />,
  );
  const [factory, services] = html.split("Boli · Voice and translation");
  expect(factory).toContain("sarvam-105b");
  expect(factory?.match(/type="radio"/g)).toHaveLength(2);
  expect(factory).toMatch(/<input [^>]*checked=""[^>]*value="sarvam-105b"/);
  expect(services).not.toContain('type="radio"');
  expect(factory).toContain("Provisioned access");
  expect(factory).toContain("Decisions only");
  for (const id of [
    "saaras:v4",
    "bulbul:v4-flash",
    "bulbul:v4-pro",
    "mayura:v1",
    "sarvam-translate:v1",
  ]) {
    expect(factory).not.toContain(id);
    expect(services).toContain(id);
  }
  const custom = renderToStaticMarkup(
    <ConnectionCatalog
      provider="custom"
      connection="Custom endpoint · https://models.example.com/v1"
      catalog={{ models: ["writer-2"] }}
      onSelect={() => {}}
    />,
  );
  expect(custom).toContain('value="writer-2"');
  expect(custom).not.toContain("Voice and translation");
});

test("Sarvam speech IDs cannot be saved as chat models even before discovery", () => {
  const html = render({
    provider: "sarvam",
    existing: {
      ...saved,
      provider: "sarvam",
      baseUrl: "https://api.sarvam.ai/v2",
      model: "saaras:v4",
    },
  });
  expect(html).toContain("Speech recognition. Select a chat model.");
  expect(html).toMatch(/<button[^>]*disabled="">Save changes/);
});

test("a saved catalog default resolves without discovery and retains explicit model choices", () => {
  const models = [
    { ...saved, tasks: { assistant: "new/model:v2", chat: "pinned-chat" } },
    { ...saved, active: false, id: "second", model: "second-model" },
  ];
  const directory = { models, available: true, speechDefault: false };
  const settings = modelSettings(models);
  expect(settings.active).toBe(saved.id);
  expect(settings.activeModel).toBe("new/model:v2");
  expect(settings.tasks).toEqual({ chat: { id: saved.id, model: "pinned-chat" } });
  expect(chatTarget(directory, "auto")).toMatchObject({ profile: saved.id, model: "new/model:v2" });
  expect(chatTarget(directory, "draft")?.model).toBe("new/model:v2");
  expect(chatTarget(directory, "chat")?.model).toBe("pinned-chat");
  expect(chatTarget(directory, "auto", saved.id)?.model).toBe(saved.model);
  expect(chatTarget(directory, "auto", saved.id, "per-chat")?.model).toBe("per-chat");
  const defaults = renderToStaticMarkup(
    <ModelDefaults directory={directory} busy={false} change={() => {}} />,
  );
  expect(defaults).toContain('class="dropdown-label">new/model:v2</span>');
  const rows = renderToStaticMarkup(
    <Tabs.Root defaultValue="tasks">
      <TaskRows
        directory={directory}
        settings={{ ...settings, activeModel: "pending-id" }}
        pick={() => {}}
        change={() => {}}
        busy={false}
      />
    </Tabs.Root>,
  );
  expect(rows).toContain("Auto model, Assistant default · Custom endpoint 1 · models.example.com");
  expect(rows).not.toContain("pending-id");
  expect(rows).toContain("Chat model, pinned-chat · Custom endpoint 1 · models.example.com");
  expect(rows).not.toContain("new/model:v2");
});

test("a legacy model-based profile name stays out of connection controls and inherited tasks", () => {
  const profile = {
    ...saved,
    name: "DeepSeek V4.1 Flash 1214",
    model: "deepseekv4.1-flash-1214",
    provider: "sarvam" as const,
    baseUrl: "https://api.sarvam.ai/v2",
    speech: true,
    tasks: { assistant: "glm5.3", draft: "writer-3" },
  };
  const directory = { models: [profile], available: true, speechDefault: false };
  const settings = modelSettings(directory.models);
  const html = renderToStaticMarkup(
    <Tabs.Root defaultValue="tasks">
      <ModelDefaults directory={directory} busy={false} change={() => {}} />
      <TaskRows
        directory={directory}
        settings={settings}
        busy={false}
        pick={() => {}}
        change={() => {}}
      />
    </Tabs.Root>,
  );
  expect(html).not.toMatch(/deepseek/i);
  expect(html).toContain('class="dropdown-label">glm5.3</span>');
  expect(html).toContain('class="dropdown-label">Sarvam</span>');
  expect(html.match(/<bdi>Assistant default<\/bdi>/g)).toHaveLength(2);
  expect(html).toContain("<bdi>writer-3</bdi>");
  expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(5);
});
