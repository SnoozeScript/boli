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

import { Tabs } from "@base-ui/react/tabs";
import { Dropdown } from "./Dropdown";
import { useTranslation } from "./Language";
import "./models.css";
import {
  AudioLines,
  Bot,
  Cable,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  Cpu,
  Download,
  FilePenLine,
  KeyRound,
  Languages,
  MessageCircle,
  MessagesSquare,
  Mic,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type Directory,
  type ModelProfile as Model,
  type ModelCatalog,
  type ModelSettings,
  modelSettings,
  type TextTask,
  textTasks,
  type VoiceTask,
  voiceOptions,
} from "../model-tasks";
import { ActionButton } from "./ActionTip";
import { Dialog } from "./builder/Dialog";
import { ConnectionCatalog, nonChatModels } from "./ConnectionCatalog";
import { Toolbar } from "./Sidebar";

type Provider = Model["provider"];
type Editor = { provider: Provider; existing?: Model };

const providerUrls: Record<Provider, string> = {
  sarvam: "https://api.sarvam.ai/v2",
  custom: "",
  anthropic: "https://api.anthropic.com/v1",
};
const newConfig = (provider: Provider) => ({
  name: "",
  baseUrl: providerUrls[provider],
  model: "",
});
const speechFallback = (available?: boolean) =>
  available
    ? "Voice and translation will use Boli’s default Sarvam key."
    : "Voice and translation will turn off until you choose a Sarvam key.";

async function request<T>(action: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/workspace/models${action}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    const message = await response.json().catch(() => null);
    throw new Error(message?.error || "Could not update model settings. Please try again.");
  }
  return response.json();
}

export function modelRoot(url: string, provider: Provider = "custom") {
  const base = url
    .trim()
    .replace(/\/+$/, "")
    .replace(provider === "anthropic" ? /\/+messages$/i : /\/+chat\/completions$/i, "");
  return provider === "anthropic" && base === "https://api.anthropic.com"
    ? providerUrls.anthropic
    : base;
}

function validRoot(url: string) {
  if (!/^https:\/\//i.test(url) || /[?#\\\s]/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.hostname.includes(".") && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function ModelEditor({
  initial,
  close,
  onSave,
  canCopy = true,
  firstSarvam = false,
  speechDefault = false,
}: {
  initial: Editor;
  close: () => void;
  onSave: (directory: Directory, catalog: ModelCatalog) => void;
  canCopy?: boolean;
  firstSarvam?: boolean;
  speechDefault?: boolean;
}) {
  const t = useTranslation();

  const [provider, setProvider] = useState(initial.provider);
  const existing = initial.existing;
  const [draft, setDraft] = useState(() => existing ?? newConfig(provider));
  const [key, setKey] = useState("");
  const [beforeCopy, setBeforeCopy] = useState<typeof draft>();
  const copy = !!beforeCopy;
  const [filter, setFilter] = useState("");
  const [catalog, setCatalog] = useState<ModelCatalog>({ models: [] });
  const options = catalog.models;
  const matchesFilter = (id: string) => id.toLowerCase().includes(filter.toLowerCase().trim());
  const [progress, setProgress] = useState<"discover" | "test" | "save">();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const baseUrl = modelRoot(draft.baseUrl, provider);
  const valid = validRoot(baseUrl);
  const keepKey = !!existing && existing.provider === provider && existing.baseUrl === baseUrl;
  const ready = valid && (keepKey || !!key.trim());
  const canDiscover = ready || (provider === "sarvam" && !existing);
  const model = draft.model.trim();
  const other = nonChatModels(provider, catalog);
  const unsupported = other.find((entry) => entry.id === model);
  const name = draft.name.trim();

  function toggleCopy(enabled: boolean) {
    if (enabled) {
      setBeforeCopy(draft);
      setDraft({ baseUrl: draft.baseUrl, name: "", model: "" });
    } else if (beforeCopy) {
      setDraft(beforeCopy);
      setBeforeCopy(undefined);
    }
  }
  function resetEndpoint() {
    setCatalog({ models: [] });
    setKey("");
  }
  function chooseModel(id: string) {
    setDraft({ ...draft, model: id });
  }
  function clear() {
    setError("");
    setNote("");
  }
  async function run(action: NonNullable<typeof progress>) {
    if (
      pending.current ||
      (action === "discover" ? !canDiscover : !ready || !model || unsupported) ||
      (action === "save" && !name)
    )
      return;
    pending.current = new AbortController();
    const { signal } = pending.current;
    setProgress(action);
    clear();
    const credentials = {
      ...(copy && action === "save" ? { copyId: existing?.id } : { id: existing?.id }),
      provider,
      baseUrl,
      apiKey: key.trim() || undefined,
    };
    try {
      if (action === "discover") {
        const result = await request<ModelCatalog>("/discover", credentials, signal);
        setFilter("");
        setCatalog(result);
        setNote(
          result.models.length
            ? `${result.models.length} ${t("chat models loaded. Choose one or enter a model ID manually.")}`
            : "No models returned. Enter a model ID manually.",
        );
      } else if (action === "test") {
        await request("/test", { ...credentials, model }, signal);
        setNote("Connection verified.");
      } else {
        const saved = await request<Directory>("", { ...credentials, name, model }, signal);
        setKey("");
        if (!signal.aborted) onSave(saved, catalog);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the endpoint.");
    } finally {
      pending.current = null;
      setProgress(undefined);
    }
  }
  return (
    <Dialog pending={progress === "save"} title={t("Provider config")} close={close}>
      <form
        className="model-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run("save");
        }}
        onChange={clear}
      >
        <fieldset disabled={!!progress}>
          <label>
            {t("Provider")}
            <Dropdown
              disabled={copy}
              value={provider}
              onValueChange={(selectedValue) => {
                const next = selectedValue as Provider;
                clear();
                setProvider(next);
                setDraft(existing?.provider === next ? existing : newConfig(next));
                resetEndpoint();
              }}
              options={[
                { value: "sarvam", label: "Sarvam" },
                { value: "custom", label: t("Custom endpoint · OpenAI compatible") },
                { value: "anthropic", label: "Anthropic · Messages API" },
              ]}
            />
          </label>
          <label>
            {t("Display name")}
            <input
              value={draft.name}
              maxLength={80}
              autoComplete="off"
              required
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <div>
            <label>
              {t("Base URL")}
              <input
                type="url"
                readOnly={provider === "sarvam" || copy}
                maxLength={500}
                value={draft.baseUrl}
                aria-describedby={provider !== "sarvam" ? "endpoint-help" : undefined}
                aria-invalid={!!baseUrl && !valid}
                required
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="https://your-provider.com/v1"
                onChange={(e) => {
                  resetEndpoint();
                  setDraft({ ...draft, baseUrl: e.target.value });
                }}
                onBlur={() => setDraft({ ...draft, baseUrl })}
              />
            </label>
            {provider !== "sarvam" && (
              <small id="endpoint-help">
                {baseUrl && !valid ? (
                  t("Enter a public HTTPS URL without credentials, query parameters or fragments.")
                ) : (
                  <>
                    {t("Use a public HTTPS base URL. Boli appends")}{" "}
                    <code>{provider === "anthropic" ? "/messages" : "/chat/completions"}</code>.
                    {provider === "anthropic" && (
                      <>
                        {" "}
                        <a
                          href="https://platform.claude.com/docs/en/api/messages/create"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Anthropic Messages API ↗
                        </a>
                      </>
                    )}
                  </>
                )}
              </small>
            )}
          </div>
          <div>
            <label>
              {t("API key")}
              <input
                type="password"
                disabled={copy}
                required={!keepKey}
                autoComplete="new-password"
                autoCapitalize="none"
                spellCheck={false}
                value={key}
                maxLength={2048}
                placeholder={
                  copy
                    ? t("Use the saved key")
                    : keepKey
                      ? t("Leave blank to keep the saved key")
                      : t("Enter your provider key")
                }
                onChange={(e) => {
                  setKey(e.target.value);
                  if (provider !== "sarvam") setCatalog({ models: [] });
                }}
              />
            </label>
            {existing && !keepKey && <small>{t("Enter a new key for this endpoint.")}</small>}
            {keepKey && !key && canCopy && (
              <label className="model-copy">
                <input
                  type="checkbox"
                  checked={copy}
                  onChange={(e) => toggleCopy(e.target.checked)}
                />
                {t("Save as a new provider with the same key")}
              </label>
            )}
            {copy && <small>{t("Choose a model ID. The original profile stays unchanged.")}</small>}
            {firstSarvam && provider === "sarvam" && (
              <small>{t("Boli will also use this key for voice and translation.")}</small>
            )}
            {existing && !copy && !keepKey && Object.keys(existing.tasks ?? {}).length > 0 && (
              <small>{t("Changing endpoints resets this connection’s task assignments.")}</small>
            )}
            {existing?.speech && provider !== "sarvam" && (
              <small>{t(speechFallback(speechDefault))}</small>
            )}
          </div>
          <div className="model-choice">
            <label htmlFor="connection-model">{t("Model ID")}</label>
            <button
              type="button"
              className="plain"
              disabled={!canDiscover}
              onClick={() => run("discover")}
            >
              {progress === "discover" ? t("Loading…") : t("Load models")}
            </button>
            <input
              id="connection-model"
              required
              value={draft.model}
              maxLength={180}
              placeholder={t("Enter the provider’s model ID")}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => chooseModel(e.target.value)}
            />
            {!!options.length && (
              <>
                {options.length > 8 && (
                  <input
                    type="search"
                    aria-label={t("Filter available models")}
                    placeholder={t("Search model IDs")}
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                )}
                <Dropdown
                  aria-label={t("Available models")}
                  value={options.includes(model) && matchesFilter(model) ? model : ""}
                  onValueChange={(selectedValue) => {
                    clear();
                    chooseModel(selectedValue);
                  }}
                  options={[
                    {
                      value: "",
                      label: `${t("Choose from")} ${options.filter(matchesFilter).length} ${t("chat models")}`,
                      disabled: true,
                    },
                    ...options.filter(matchesFilter).map((id) => ({
                      value: id,
                      group: provider === "sarvam" ? "Sarvam Token Factory" : undefined,
                      label:
                        id + (catalog.provisioned?.includes(id) ? t(" · Provisioned access") : ""),
                    })),
                    ...other
                      .filter((entry) => matchesFilter(entry.id))
                      .map((entry) => ({
                        value: entry.id,
                        group: entry.voice ? `Boli · ${t("Voice and translation")}` : t("Other"),
                        label: `${entry.id} · ${t(entry.label)}`,
                        disabled: true,
                      })),
                  ]}
                />
              </>
            )}
          </div>
          {unsupported && (
            <p role="alert">
              {t(unsupported.label)}
              {t(". Select a chat model.")}
            </p>
          )}
          {catalog.provisioned?.includes(model) && (
            <small>{t("This model requires provisioned access for your organization.")}</small>
          )}
          {error && <p role="alert">{t(error)}</p>}
          {note && <p role="status">{t(note)}</p>}
          <small>{t("Testing sends a short prompt to this provider and may incur charges.")}</small>
          <div className="model-actions">
            <button
              type="button"
              disabled={!ready || !model || !!unsupported}
              onClick={() => run("test")}
            >
              <Radio />
              {progress === "test" ? t("Testing…") : t("Test connection")}
            </button>
            <button type="button" className="plain" onClick={close}>
              {t("Cancel")}
            </button>
            <button
              type="submit"
              className="cta"
              disabled={!ready || !model || !name || !!unsupported}
            >
              {progress === "save"
                ? t("Saving…")
                : copy
                  ? t("Save copy")
                  : existing
                    ? t("Save changes")
                    : t("Save")}
            </button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}

const tasks = {
  auto: { label: "Auto", detail: "Workspace lookups and survey edits with tools", icon: Sparkles },
  chat: {
    label: "Chat",
    detail: "Read-only questions and document summaries",
    icon: MessageCircle,
  },
  draft: {
    label: "Survey drafting",
    detail: "Create or revise a survey in Draft mode",
    icon: FilePenLine,
  },
  report: {
    label: "Response insights",
    detail: "Summarize answers and extract findings",
    icon: ChartNoAxesCombined,
  },
  turn: {
    label: "Practice replies",
    detail: "Interpret transcripts during a survey test",
    icon: MessagesSquare,
  },
};
const voiceTasks = {
  translate: { label: "Survey translation", icon: Languages },
  speak: { label: "Practice playback", icon: Volume2 },
  audio: { label: "Questionnaire audio", icon: Download },
};
const voiceLabels: Record<string, string> = {
  auto: "Automatic by language",
  "sarvam-translate:v1": "Sarvam Translate v1 · Formal",
  "bulbul:v4-flash": "Bulbul v4 Flash",
  "bulbul:v4-pro": "Bulbul v4 Pro",
};
type Catalog = Partial<ModelCatalog> & { loading?: boolean; error?: string };
type Catalogs = Record<string, Catalog>;

// A saved profile can be named after its original model. Connection controls
// identify the provider independently of the model selected for any task.
function useConnectionLabels(models: Model[]) {
  const t = useTranslation();
  function providerName(profile: Model) {
    const name =
      profile.provider === "sarvam"
        ? "Sarvam"
        : profile.provider === "anthropic"
          ? "Anthropic"
          : t("Custom endpoint");
    const same = models.filter(
      (item) => item.provider === profile.provider && item.baseUrl === profile.baseUrl,
    );
    if (same.length < 2) return name;
    const index = same.findIndex((item) => item.id === profile.id);
    return `${name} ${index + 1}`;
  }
  const connectionLabel = (profile: Model) => `${providerName(profile)} · ${profile.baseUrl}`;
  return { providerName, connectionLabel };
}

function selectDefault(settings: ModelSettings, profile?: Model, model?: string): ModelSettings {
  return {
    ...settings,
    active: profile?.id ?? null,
    activeModel: profile && model !== profile.model ? model : undefined,
  };
}

// Keep saved and pending choices selectable even before discovery or after a refresh.
function knownModels(profile: Model, settings: ModelSettings, catalog?: Catalog) {
  const ids = new Set([
    profile.model,
    profile.tasks?.assistant,
    settings.active === profile.id ? settings.activeModel : undefined,
    ...textTasks.map((key) => profile.tasks?.[key]),
    ...Object.values(settings.tasks).map((choice) =>
      choice?.id === profile.id ? choice.model : undefined,
    ),
    ...(catalog?.models ?? []),
  ]);
  return [...ids].filter((id): id is string => !!id);
}

function taskDefault(task: TextTask, directory: Directory, settings: ModelSettings) {
  if (task === "report" || task === "turn") {
    if (!settings.speech && !directory.speechDefault) return;
    return {
      model: task === "report" ? "sarvam-105b" : "sarvam-105b-conversations",
      profile: directory.models.find((m) => m.id === settings.speech),
      host: "api.sarvam.ai",
    };
  }
  const profile = directory.models.find((m) => m.id === settings.active);
  const connection = profile ?? directory.defaultConnection;
  const model = (profile && settings.activeModel) ?? connection?.model ?? directory.defaultName;
  if (!model) return;
  return { model, profile, host: connection && new URL(connection.baseUrl).host };
}

export function ModelDefaults({
  directory,
  busy,
  catalogs = {},
  settings = modelSettings(directory.models),
  change,
}: {
  directory: Directory;
  busy: boolean;
  catalogs?: Catalogs;
  settings?: ModelSettings;
  change: (settings: ModelSettings) => void;
}) {
  const t = useTranslation();

  const { models, defaultName, speechDefault } = directory;
  const { providerName, connectionLabel } = useConnectionLabels(models);
  const sarvam = models.filter((m) => m.provider === "sarvam");
  const assistant = models.find((m) => m.id === settings.active);
  const speech = sarvam.find((m) => m.id === settings.speech);
  const endpoint = assistant ?? directory.defaultConnection;
  const choices = models.flatMap((profile) => {
    const catalog = catalogs[profile.id];
    const unsupported = new Set(nonChatModels(profile.provider, catalog).map((item) => item.id));
    const ids = knownModels(profile, settings, catalog);
    const group = connectionLabel(profile);
    return ids.map((model) => ({
      profile,
      model,
      value: model === profile.model ? profile.id : `${profile.id}:${model}`,
      label: model + (catalog?.provisioned?.includes(model) ? t(" · Provisioned access") : ""),
      group,
      disabled: unsupported.has(model),
    }));
  });
  const chosen = choices.find(
    (choice) =>
      choice.profile.id === settings.active &&
      choice.model === (settings.activeModel ?? assistant?.model),
  );
  return (
    <section className="model-defaults">
      <label>
        <span>
          <Bot aria-hidden="true" />
          {t("Assistant default")}
          {endpoint && <small dir="ltr">{new URL(endpoint.baseUrl).host}</small>}
        </span>
        <Dropdown
          aria-label={t("Default model")}
          disabled={busy || !models.length}
          value={chosen?.value ?? ""}
          triggerLabel={chosen?.model}
          title={chosen && `${chosen.model} · ${chosen.group}`}
          onValueChange={(value) => {
            const choice = choices.find((entry) => entry.value === value);
            change(selectDefault(settings, choice?.profile, choice?.model));
          }}
          options={[
            { value: "", label: defaultName ? `${t("Boli default")} · ${defaultName}` : t("Off") },
            ...choices,
          ]}
        />
      </label>
      <label>
        <span>
          <KeyRound aria-hidden="true" />
          {t("Voice and translation key")}
          {(speech || speechDefault) && <small dir="ltr">api.sarvam.ai</small>}
        </span>
        <Dropdown
          aria-label={t("Voice and translation key")}
          disabled={busy || !sarvam.length}
          value={settings.speech ?? ""}
          triggerLabel={speech && providerName(speech)}
          title={speech && connectionLabel(speech)}
          onValueChange={(selectedValue) =>
            change({
              ...settings,
              speech: selectedValue || null,
            })
          }
          options={[
            { value: "", label: speechDefault ? t("Boli default · Sarvam") : t("Off") },
            ...sarvam.map((item) => ({ value: item.id, label: connectionLabel(item) })),
          ]}
        />
        {!sarvam.length && !speechDefault && (
          <small>{t("Add a Sarvam model to enable voice and translation.")}</small>
        )}
      </label>
    </section>
  );
}

function LoadModels({ catalog, load }: { catalog?: Catalog; load: () => void }) {
  const t = useTranslation();

  return (
    <button type="button" className="load-models" disabled={catalog?.loading} onClick={load}>
      {catalog?.models?.length ? <RefreshCw /> : <Download />}
      {catalog?.loading ? t("Loading…") : catalog?.models?.length ? t("Refresh") : t("Load models")}
    </button>
  );
}

export function TaskPicker({
  task,
  directory,
  settings,
  catalogs,
  load,
  select,
  close,
}: {
  task: TextTask;
  directory: Directory;
  settings: ModelSettings;
  catalogs: Catalogs;
  load: (model: Model) => void;
  select: (choice?: { id: string; model: string }) => void;
  close: () => void;
}) {
  const t = useTranslation();

  const [query, setQuery] = useState("");
  const { providerName, connectionLabel } = useConnectionLabels(directory.models);
  const current = settings.tasks[task];
  const inherited = taskDefault(task, directory, settings);
  const [manual, setManual] = useState("");
  const [modelId, setModelId] = useState("");
  const id = modelId.trim();
  const validId = /^[!-~]{1,180}$/.test(id);
  const manualProfile = directory.models.find((m) => m.id === manual);
  const unsupportedId =
    manualProfile &&
    nonChatModels(manualProfile.provider, catalogs[manual]).find((entry) => entry.id === id);
  const search = query.trim().toLowerCase();
  const groups = directory.models.map((profile) => {
    const provider = providerName(profile);
    const other = nonChatModels(profile.provider, catalogs[profile.id]);
    const ids = new Set([
      ...knownModels(profile, settings, catalogs[profile.id]),
      ...other.filter((entry) => search || !entry.voice).map((entry) => entry.id),
    ]);
    const matches = [...ids].filter((model) =>
      `${profile.name} ${provider} ${profile.baseUrl} ${model}`.toLowerCase().includes(search),
    );
    return { profile, matches, provider, other };
  });
  const hasMatches = groups.some((group) => group.matches.length);
  return (
    <Dialog title={t(tasks[task].label)} close={close}>
      <div className="task-picker">
        <p>
          {task === "auto" || task === "chat"
            ? t("Choose a model that supports tool calling.")
            : t("Choose a model that supports JSON output.")}
        </p>
        {manual ? (
          <form
            className="manual-model"
            onSubmit={(event) => {
              event.preventDefault();
              if (validId && !unsupportedId) select({ id: manual, model: id });
            }}
          >
            <label>
              {t("Connection")}
              <Dropdown
                aria-label={t("Connection")}
                value={manual}
                title={manualProfile && connectionLabel(manualProfile)}
                options={directory.models.map((item) => ({
                  value: item.id,
                  label: connectionLabel(item),
                }))}
                onValueChange={setManual}
              />
            </label>
            <label>
              {t("Model ID")}
              <input
                required
                aria-invalid={!!modelId && !validId}
                maxLength={180}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                placeholder={t("Enter the provider’s model ID")}
                value={modelId}
                onChange={(event) => setModelId(event.target.value)}
              />
            </label>
            {modelId && !validId && <p role="alert">{t("Please enter a valid value.")}</p>}
            {unsupportedId && <p role="alert">{t(unsupportedId.label)}</p>}
            {catalogs[manual]?.provisioned?.includes(id) && (
              <small>{t("This model requires provisioned access for your organization.")}</small>
            )}
            <div className="model-actions">
              <button type="button" className="plain" onClick={() => setManual("")}>
                {t("Cancel")}
              </button>
              <button type="submit" className="cta" disabled={!validId || !!unsupportedId}>
                {t("Done")}
              </button>
            </div>
          </form>
        ) : (
          <>
            <label className="model-search">
              <Search />
              <input
                type="search"
                aria-label={t("Search models")}
                placeholder={t("Search models and connections")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="task-options">
              <button type="button" aria-pressed={!current} onClick={() => select()}>
                <span>
                  {t("Use default")}
                  <small>
                    {inherited
                      ? [inherited.model, inherited.host].filter(Boolean).join(" · ")
                      : t("Off")}
                  </small>
                </span>
                {!current && <Check />}
              </button>
              {!hasMatches && <p>{t("No matches. Try another search or load more models.")}</p>}
              {groups.map(({ profile, matches, provider, other }) => {
                if (hasMatches && !matches.length) return null;
                const catalog = catalogs[profile.id];
                return (
                  <section key={profile.id}>
                    <div className="model-group">
                      <div>
                        <b>{provider}</b>
                        <small>
                          <bdi>{profile.baseUrl}</bdi>
                        </small>
                      </div>
                      <LoadModels catalog={catalog} load={() => load(profile)} />
                    </div>
                    {catalog?.error && <p role="alert">{t(catalog.error)}</p>}
                    {matches.map((model) => {
                      const unsupported = other.find((entry) => entry.id === model);
                      const provisioned = catalog?.provisioned?.includes(model);
                      const checked = current?.id === profile.id && current.model === model;
                      return (
                        <button
                          type="button"
                          key={model}
                          disabled={!!unsupported}
                          aria-pressed={checked}
                          onClick={() => select({ id: profile.id, model })}
                        >
                          {model}
                          {unsupported && <small>{t(unsupported.label)}</small>}
                          {provisioned && <small>{t("Provisioned access")}</small>}
                          {checked && <Check />}
                        </button>
                      );
                    })}
                  </section>
                );
              })}
            </div>
            <button
              type="button"
              className="manual-trigger plain"
              onClick={() => {
                setManual(current?.id ?? inherited?.profile?.id ?? directory.models[0]?.id ?? "");
                setModelId(query.trim());
              }}
            >
              <Plus />
              {t("Enter the provider’s model ID")}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

export function TaskRows({
  directory,
  settings,
  change,
  pick,
  busy,
}: {
  directory: Directory;
  settings: ModelSettings;
  change: (next: ModelSettings) => void;
  pick: (task: TextTask) => void;
  busy: boolean;
}) {
  const t = useTranslation();
  const { providerName } = useConnectionLabels(directory.models);

  return (
    <>
      <Tabs.Panel value="tasks" className="model-list">
        <div className="model-rows">
          {textTasks.map((task) => {
            const { label, detail, icon: Icon } = tasks[task];
            const selected = settings.tasks[task];
            const inherited = taskDefault(task, directory, settings);
            const profile = selected
              ? directory.models.find((m) => m.id === selected.id)
              : inherited?.profile;
            const followsAssistant = !selected && inherited && task !== "report" && task !== "turn";
            const id = followsAssistant
              ? t("Assistant default")
              : (selected?.model ?? inherited?.model ?? t("Off"));
            const host = profile ? new URL(profile.baseUrl).host : inherited?.host;
            const source = profile ? providerName(profile) : inherited && t("Boli default");
            const description = [
              id,
              source !== id && source,
              host,
              !followsAssistant && !selected && inherited && t("Default"),
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <div className="model-row task-row" key={task}>
                <Icon aria-hidden="true" />
                <div>
                  <b>{t(label)}</b>
                  <p>{t(detail)}</p>
                </div>
                <div className="task-assignment">
                  <button
                    type="button"
                    className="task-select"
                    data-assigned={!!selected}
                    disabled={busy || !directory.models.length}
                    aria-label={`${t(label)} ${t("model")}, ${description}`}
                    title={description}
                    aria-haspopup="dialog"
                    onClick={() => pick(task)}
                  >
                    <span>
                      <bdi>{id}</bdi>
                      {source && (
                        <small>
                          {selected && source !== id ? `${source} · ` : ""}
                          {host ?? source}
                        </small>
                      )}
                    </span>
                    {!followsAssistant && !selected && inherited && (
                      <span className="model-default-label">{t("Default")}</span>
                    )}
                    <ChevronDown aria-hidden="true" />
                  </button>
                  {selected && (
                    <ActionButton
                      className="icon"
                      title={t("Use default")}
                      aria-label={`${t("Use default")} · ${t(label)}`}
                      disabled={busy}
                      onClick={() =>
                        change({ ...settings, tasks: { ...settings.tasks, [task]: undefined } })
                      }
                    >
                      <RotateCcw />
                    </ActionButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="model-notes">
          <p>
            <ShieldCheck aria-hidden="true" />
            {t(
              "Each provider receives the data needed for its task. Individual answers in the assistant require your permission.",
            )}
          </p>
          {textTasks.some((key) => settings.tasks[key]) && (
            <button
              type="button"
              className="plain"
              disabled={busy}
              onClick={() => change({ ...settings, tasks: {} })}
            >
              <RotateCcw />
              {t("Use defaults")}
            </button>
          )}
        </div>
      </Tabs.Panel>
      <Tabs.Panel value="voice" className="model-list">
        {!settings.speech && !directory.speechDefault ? (
          <p>
            {t("Voice and translation key")} · {t("Off")}
          </p>
        ) : (
          <>
            <p>
              {settings.speech
                ? t(
                    "Sarvam handles audio and translation. Pro requires access and supports up to 500 characters per clip.",
                  )
                : t(
                    "Using the server’s Sarvam settings. Select a personal key to customize these models.",
                  )}
            </p>
            <div className="model-rows">
              {(Object.keys(voiceTasks) as VoiceTask[]).map((task) => {
                const { label, icon: Icon } = voiceTasks[task];
                return (
                  <div className="model-row task-row" key={task}>
                    <Icon />
                    <div>
                      <b>{t(label)}</b>
                      {task === "translate" &&
                        (!settings.speech || settings.voice.translate === "auto") && (
                          <p>Mayura v1 · Sarvam Translate v1</p>
                        )}
                    </div>
                    <Dropdown
                      aria-label={t(label)}
                      disabled={busy || !settings.speech}
                      value={settings.speech ? settings.voice[task] : voiceOptions[task][0]}
                      onValueChange={(selectedValue) =>
                        change({ ...settings, voice: { ...settings.voice, [task]: selectedValue } })
                      }
                      options={voiceOptions[task].map((value) => ({
                        value,
                        label:
                          value === "auto"
                            ? t("Automatic by language")
                            : value === "sarvam-translate:v1"
                              ? `Sarvam Translate v1 · ${t("Formal")}`
                              : (voiceLabels[value] ?? value),
                      }))}
                    />
                  </div>
                );
              })}
              <div className="model-row task-row">
                <Mic />
                <div>
                  <b>{t("Speech recognition")}</b>
                </div>
                <small>{"Saaras v4"}</small>
              </div>
            </div>
          </>
        )}
      </Tabs.Panel>
    </>
  );
}

export function ProviderDetails({
  profile,
  directory,
  settings,
}: {
  profile: Model;
  directory: Directory;
  settings: ModelSettings;
}) {
  const t = useTranslation();
  const assignments = new Map<string, string[]>();
  for (const task of textTasks) {
    const choice = settings.tasks[task];
    const fallback = choice ? undefined : taskDefault(task, directory, settings);
    if ((choice?.id ?? fallback?.profile?.id) !== profile.id) continue;
    const model = choice?.model ?? fallback?.model;
    if (!model) continue;
    const names = assignments.get(model) ?? [];
    names.push(t(tasks[task].label));
    assignments.set(model, names);
  }
  return (
    <>
      <dl className="provider-info">
        <div>
          <dt>{t("Display name")}</dt>
          <dd>
            <bdi>{profile.name}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t("Model ID")}</dt>
          <dd>
            <bdi>{profile.model}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t("API key")}</dt>
          <dd>
            <KeyRound aria-hidden="true" />
            {t("Saved")}
          </dd>
        </div>
        {settings.active === profile.id && (
          <div>
            <dt>{t("Assistant default")}</dt>
            <dd>
              <bdi>{settings.activeModel ?? profile.model}</bdi>
            </dd>
          </div>
        )}
      </dl>
      {assignments.size > 0 && (
        <section>
          <h3>{t("Models by task")}</h3>
          <dl className="provider-assignments">
            {Array.from(assignments, ([model, labels]) => (
              <div key={model}>
                <dt>{labels.join(", ")}</dt>
                <dd>
                  <bdi>{model}</bdi>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {settings.speech === profile.id && (
        <section>
          <h3>{t("Voice and translation")}</h3>
          <dl className="provider-assignments">
            {(Object.keys(voiceTasks) as VoiceTask[]).map((task) => (
              <div key={task}>
                <dt>{t(voiceTasks[task].label)}</dt>
                <dd>{t(voiceLabels[settings.voice[task]] ?? settings.voice[task])}</dd>
              </div>
            ))}
            <div>
              <dt>{t("Speech recognition")}</dt>
              <dd>Saaras v4</dd>
            </div>
          </dl>
        </section>
      )}
    </>
  );
}

export function ConnectedProviders({
  directory,
  settings,
  catalogs,
  busy,
  dirty,
  load,
  change,
  edit,
  remove,
}: {
  directory: Directory;
  settings: ModelSettings;
  catalogs: Catalogs;
  busy: boolean;
  dirty: boolean;
  load: (profile: Model) => void;
  change: (settings: ModelSettings) => void;
  edit: (profile: Model) => void;
  remove: (profile: Model) => void;
}) {
  const t = useTranslation();
  const { models } = directory;
  const { providerName, connectionLabel } = useConnectionLabels(models);
  const [expanded, setExpanded] = useState<string>();
  if (!models.length)
    return (
      <>
        {!directory.defaultName && !directory.speechDefault && <h2>{t("Connected providers")}</h2>}
        <div className="provider-empty">
          <Cable aria-hidden="true" />
          <div>
            <strong>{t("No providers connected yet.")}</strong>
            <p>{t("Connect a provider to load available models and choose one for each task.")}</p>
          </div>
        </div>
      </>
    );
  return (
    <>
      {dirty && <p>{t("Save or discard changes before editing connections.")}</p>}
      {models.length >= 20 && <p>{t("You’ve reached the limit of 20 connected providers.")}</p>}
      <ul className="provider-list" aria-label={t("Connected providers")}>
        {models.map((item) => {
          const catalog = catalogs[item.id];
          const label = connectionLabel(item);
          const isOpen = expanded === item.id;
          const disabled = busy || dirty || catalog?.loading;
          return (
            <li key={item.id} className="connection">
              <div className="connection-row">
                <button
                  type="button"
                  className="model-row connection-toggle"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `details-${item.id}` : undefined}
                  onClick={() => setExpanded(isOpen ? undefined : item.id)}
                >
                  <Cpu aria-hidden="true" />
                  <span>
                    <b>{providerName(item)}</b>
                    <small>
                      <bdi>{item.baseUrl}</bdi>
                    </small>
                  </span>
                  <ChevronDown aria-hidden="true" />
                </button>
                <ActionButton
                  className="icon"
                  type="button"
                  disabled={disabled}
                  aria-label={`${t("Edit")} ${label}`}
                  title={t("Edit, copy or test")}
                  onClick={() => edit(item)}
                >
                  <Pencil />
                </ActionButton>
                <ActionButton
                  className="icon"
                  type="button"
                  disabled={disabled}
                  aria-label={`${t("Remove")} ${label}`}
                  title={t("Remove")}
                  onClick={() => remove(item)}
                >
                  <Trash2 />
                </ActionButton>
              </div>
              {isOpen && (
                <div id={`details-${item.id}`} className="provider-details">
                  <ProviderDetails profile={item} directory={directory} settings={settings} />
                  <LoadModels catalog={catalog} load={() => load(item)} />
                  {catalog?.error && <p role="alert">{t(catalog.error)}</p>}
                  {catalog?.models && (
                    <ConnectionCatalog
                      provider={item.provider}
                      connection={label}
                      catalog={catalog}
                      busy={busy || catalog.loading}
                      selected={
                        settings.active === item.id
                          ? (settings.activeModel ?? item.model)
                          : undefined
                      }
                      onSelect={(model) => change(selectDefault(settings, item, model))}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function ModelsPage() {
  const t = useTranslation();

  const [directory, setDirectory] = useState<Directory>();
  const [tab, setTab] = useState<string>();
  const [draft, setDraft] = useState<ModelSettings>();
  const [catalogs, setCatalogs] = useState<Catalogs>({});
  const [editor, setEditor] = useState<Editor>();
  const [removal, remove] = useState<Model>();
  const [task, pick] = useState<TextTask>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const models = directory?.models ?? [];
  const { connectionLabel } = useConnectionLabels(models);
  const saved = modelSettings(models);
  const settings = draft ?? saved;
  const dirty = !!draft;
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const abort = new AbortController();
    request<Directory>("", undefined, abort.signal)
      .then(setDirectory)
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const leave = (event: Event) => {
      if (!window.confirm(t("Discard unsaved model settings?"))) event.preventDefault();
    };
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("boli:leave", leave);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener("boli:leave", leave);
      window.removeEventListener("beforeunload", unload);
    };
  }, [dirty, t]);

  function change(next: ModelSettings) {
    const same =
      next.active === saved.active &&
      next.activeModel === saved.activeModel &&
      next.speech === saved.speech &&
      textTasks.every(
        (k) =>
          next.tasks[k]?.id === saved.tasks[k]?.id &&
          next.tasks[k]?.model === saved.tasks[k]?.model,
      ) &&
      (!next.speech || JSON.stringify(next.voice) === JSON.stringify(saved.voice));
    setDraft(same ? undefined : next);
    setNotice("");
    setError("");
  }
  function open(initial: Editor) {
    setNotice("");
    setError("");
    setEditor(initial);
  }
  function commit(next: Directory, success: string) {
    setDirectory(next);
    setDraft(undefined);
    setNotice(success);
    setError("");
    window.dispatchEvent(new Event("boli:models"));
  }
  async function update(path: string, success: string, body?: object) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await request<Directory>(path, body);
      commit(next, success);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update settings.");
    } finally {
      setBusy(false);
    }
  }
  async function load({ id, provider, baseUrl }: Model) {
    if (catalogs[id]?.loading) return;
    const set = (patch: Catalog) =>
      setCatalogs((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
    set({ loading: true, error: undefined });
    try {
      const result = await request<ModelCatalog>("/discover", {
        id,
        provider,
        baseUrl,
      });
      set({
        ...result,
        loading: false,
        error: result.models.length ? undefined : "No models returned. Enter a model ID manually.",
      });
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : "Could not load models." });
    }
  }
  return (
    <main className="workspace models">
      <Toolbar>
        {dirty ? (
          <>
            <button type="button" className="plain" disabled={busy} onClick={() => change(saved)}>
              {t("Discard")}
            </button>
            <button
              type="button"
              className="cta"
              disabled={busy}
              onClick={() => update("/settings", "Model settings saved.", settings)}
            >
              {busy ? t("Saving…") : t("Save changes")}
            </button>
          </>
        ) : directory?.available ? (
          <button
            type="button"
            className="cta"
            disabled={busy || models.length >= 20}
            onClick={() => open({ provider: "sarvam" })}
          >
            <Plus />
            {t("Add provider")}
          </button>
        ) : null}
      </Toolbar>
      {error && (
        <p role="alert" className="model-feedback">
          {t(error)}
        </p>
      )}
      {notice && (
        <p role="status" className="model-feedback">
          {t(notice)}
        </p>
      )}
      {!directory ? (
        error ? (
          <button disabled={busy} type="button" onClick={() => update("", "")}>
            {t("Try again")}
          </button>
        ) : (
          <div role="status" className="workspace-loading">
            {t("Loading models…")}
          </div>
        )
      ) : !directory.available ? (
        <p>
          {t(
            "Model settings are unavailable. Ask your administrator to enable encrypted key storage.",
          )}
        </p>
      ) : (
        <>
          <Tabs.Root
            className="model-setup"
            value={tab ?? (models.length ? "tasks" : "connections")}
            onValueChange={(value) => setTab(value)}
          >
            {(models.length > 0 || directory.defaultName || directory.speechDefault) && (
              <>
                <ModelDefaults
                  directory={directory}
                  catalogs={catalogs}
                  settings={settings}
                  busy={busy}
                  change={change}
                />
                <Tabs.List className="model-tabs" aria-label={t("AI models")}>
                  <Tabs.Tab value="tasks">
                    <SlidersHorizontal />
                    {t("Models by task")}
                  </Tabs.Tab>
                  {(directory.speechDefault ||
                    models.some((item) => item.provider === "sarvam")) && (
                    <Tabs.Tab value="voice">
                      <AudioLines />
                      {t("Voice and translation")}
                    </Tabs.Tab>
                  )}
                  <Tabs.Tab value="connections">
                    <Cable />
                    {t("Connected providers")}
                    <span>{models.length}</span>
                  </Tabs.Tab>
                </Tabs.List>
                <TaskRows
                  directory={directory}
                  settings={settings}
                  busy={busy}
                  change={change}
                  pick={pick}
                />
              </>
            )}
            <Tabs.Panel value="connections" className="connections">
              <ConnectedProviders
                directory={directory}
                settings={settings}
                catalogs={catalogs}
                busy={busy}
                dirty={dirty}
                load={load}
                change={change}
                edit={(item) => open({ provider: item.provider, existing: item })}
                remove={remove}
              />
            </Tabs.Panel>
          </Tabs.Root>
          {task && (
            <TaskPicker
              task={task}
              directory={directory}
              settings={settings}
              catalogs={catalogs}
              load={load}
              close={() => pick(undefined)}
              select={(choice) => {
                change({ ...settings, tasks: { ...settings.tasks, [task]: choice } });
                pick(undefined);
              }}
            />
          )}
        </>
      )}
      {editor && (
        <ModelEditor
          initial={editor}
          canCopy={models.length < 20}
          firstSarvam={!models.some((m) => m.provider === "sarvam")}
          speechDefault={directory?.speechDefault}
          close={() => setEditor(undefined)}
          onSave={(next, catalog) => {
            const profile =
              next.models.find((m) => !models.some((old) => old.id === m.id)) ?? editor.existing;
            if (profile && catalog.models.length)
              setCatalogs((all) => ({ ...all, [profile.id]: catalog }));
            setTab("connections");
            commit(next, "Model settings saved.");
            setEditor(undefined);
          }}
        />
      )}
      {removal && (
        <Dialog title={t("Remove provider?")} close={() => remove(undefined)}>
          <p>
            {t("Remove")} {connectionLabel(removal)} {t("and its saved API key from this account?")}{" "}
            {removal.active &&
              (directory?.defaultName
                ? `${t("The assistant will use")} ${directory.defaultName}.`
                : t("Choose another default to use the assistant again."))}{" "}
            {removal.speech && t(speechFallback(directory?.speechDefault))}{" "}
            {Object.keys(removal.tasks ?? {}).length > 0 &&
              t("Tasks using this connection will return to their defaults.")}
          </p>
          <div className="model-actions">
            <button type="button" onClick={() => remove(undefined)}>
              {t("Cancel")}
            </button>
            <button
              className="model-remove"
              type="button"
              onClick={() => {
                remove(undefined);
                void update(`/${removal.id}/delete`, "Provider removed.", {});
              }}
            >
              {t("Remove")}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
