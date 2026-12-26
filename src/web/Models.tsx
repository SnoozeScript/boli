import { Dropdown } from "./Dropdown";
import { useTranslation } from "./Language";
import "./models.css";
import {
  AudioLines,
  Cable,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  FilePenLine,
  Languages,
  MessageCircle,
  MessagesSquare,
  Mic,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Server,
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
import { Dialog } from "./builder/Dialog";
import { Toolbar } from "./Sidebar";

type Provider = Model["provider"];
type Editor = { provider: Provider; existing?: Model };

const tokenFactory = {
  name: "DeepSeek V4.1 Flash 1214",
  baseUrl: "https://api.sarvam.ai/v2",
  model: "deepseekv4.1-flash-1214",
};
const custom = { name: "", baseUrl: "", model: "" };
const preset = (provider: Provider) => (provider === "sarvam" ? tokenFactory : custom);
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

export function modelRoot(url: string) {
  return url
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/+chat\/completions$/i, "");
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
  onSave: (directory: Directory, editing: boolean, catalog: ModelCatalog) => void;
  canCopy?: boolean;
  firstSarvam?: boolean;
  speechDefault?: boolean;
}) {
  const t = useTranslation();

  const [provider, setProvider] = useState(initial.provider);
  const existing = initial.existing;
  const [draft, setDraft] = useState(existing ?? preset(provider));
  const [key, setKey] = useState("");
  const [copy, setCopy] = useState(false);
  const [filter, setFilter] = useState("");
  const [catalog, setCatalog] = useState<ModelCatalog>({ models: [] });
  const options = catalog.models;
  const matchesFilter = (id: string) => id.toLowerCase().includes(filter.toLowerCase().trim());
  const [progress, setProgress] = useState<"discover" | "test" | "save">();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const baseUrl = modelRoot(draft.baseUrl);
  const valid = validRoot(baseUrl);
  const keepKey = !!existing && existing.provider === provider && existing.baseUrl === baseUrl;
  const ready = valid && (keepKey || !!key.trim());
  const canDiscover = ready || (provider === "sarvam" && !existing);
  const model = draft.model.trim();
  const unsupported = catalog.other?.find((entry) => entry.id === model);
  const name = draft.name.trim();
  const suffix = ` (${t("copy")})`;
  const copyName = existing ? `${existing.name.slice(0, 80 - suffix.length)}${suffix}` : "";

  function toggleCopy(enabled: boolean) {
    setCopy(enabled);
    if (enabled && name === existing?.name) {
      setDraft({ ...draft, name: model === existing.model ? copyName : model.slice(0, 80) });
    } else if (!enabled && existing && name === copyName) {
      setDraft({ ...draft, name: existing.name });
    }
  }
  function resetEndpoint() {
    setCatalog({ models: [] });
    setKey("");
  }
  function chooseModel(id: string) {
    const autoName = (value: string) =>
      provider === "sarvam" && value === tokenFactory.model
        ? tokenFactory.name
        : value.trim().slice(0, 80);
    const inherited = !name || name === autoName(model) || (copy && name === copyName);
    setDraft({ ...draft, model: id, name: inherited ? autoName(id) : draft.name });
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
        if (!signal.aborted) onSave(saved, !!existing && !copy, catalog);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the endpoint.");
    } finally {
      pending.current = null;
      setProgress(undefined);
    }
  }
  return (
    <Dialog
      pending={progress === "save"}
      title={copy ? t("Copy model") : existing ? t("Edit model") : t("Add model")}
      close={close}
    >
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
                setProvider(next);
                setDraft(existing?.provider === next ? existing : preset(next));
                resetEndpoint();
              }}
              options={[
                { value: "sarvam", label: "Sarvam Token Factory" },
                { value: "custom", label: t("Custom endpoint · OpenAI compatible") },
              ]}
            />
          </label>
          <label>
            {t("Display name")}
            <input
              value={draft.name}
              maxLength={80}
              autoComplete="off"
              placeholder={t("Survey assistant")}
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
                aria-describedby={provider === "custom" ? "endpoint-help" : undefined}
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
            {provider === "custom" && (
              <small id="endpoint-help">
                {baseUrl && !valid ? (
                  t("Enter a public HTTPS URL without credentials, query parameters or fragments.")
                ) : (
                  <>
                    {t("Use a public HTTPS base URL. Boli appends")} <code>/chat/completions</code>.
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
                {t("Save as a new model with the same key")}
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
                  onValueChange={(selectedValue) => chooseModel(selectedValue)}
                  options={[
                    {
                      value: "",
                      label: `${t("Choose from")} ${options.filter(matchesFilter).length} ${t("chat models")}`,
                      disabled: true,
                    },
                    ...options.filter(matchesFilter).map((id) => ({
                      value: id,
                      label:
                        id + (catalog.provisioned?.includes(id) ? t(" · Provisioned access") : ""),
                    })),
                    ...(catalog.other ?? [])
                      .filter((entry) => matchesFilter(entry.id))
                      .map(({ id, label }) => ({
                        value: id,
                        label: `${id} · ${t(label)}`,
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
                    : t("Save model")}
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

function fallback(task: TextTask, directory: Directory, settings: ModelSettings, off: string) {
  if (task === "report" || task === "turn") {
    if (!settings.speech && !directory.speechDefault) return off;
    return task === "report" ? "sarvam-105b" : "sarvam-105b-conversations";
  }
  return (
    directory.models.find((m) => m.id === settings.active)?.model ?? directory.defaultName ?? off
  );
}

export function ModelDefaults({
  directory,
  busy,
  settings = modelSettings(directory.models),
  change,
}: {
  directory: Directory;
  busy: boolean;
  settings?: ModelSettings;
  change: (settings: ModelSettings) => void;
}) {
  const t = useTranslation();

  const { models, defaultName, speechDefault } = directory;
  const sarvam = models.filter((m) => m.provider === "sarvam");
  return (
    <section className="model-defaults">
      <label>
        {t("Assistant default")}
        <Dropdown
          aria-label={t("Default model")}
          disabled={busy || !models.length}
          value={settings.active ?? ""}
          onValueChange={(selectedValue) => change({ ...settings, active: selectedValue || null })}
          options={[
            { value: "", label: defaultName ? `${t("Boli default")} · ${defaultName}` : t("Off") },
            ...models.map((item) => ({
              value: item.id,
              label: `${item.name} · ${item.name !== item.model ? `${item.model} · ` : ""}${new URL(item.baseUrl).host}`,
            })),
          ]}
        />
      </label>
      <label>
        {t("Voice and translation key")}
        <Dropdown
          aria-label={t("Voice and translation key")}
          disabled={busy || !sarvam.length}
          value={settings.speech ?? ""}
          onValueChange={(selectedValue) =>
            change({
              ...settings,
              speech: selectedValue || null,
              voice: selectedValue ? settings.voice : modelSettings([]).voice,
            })
          }
          options={[
            { value: "", label: speechDefault ? t("Boli default · Sarvam") : t("Off") },
            ...sarvam.map((item) => ({ value: item.id, label: item.name })),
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
  const current = settings.tasks[task];
  const groups = directory.models.map((profile) => {
    const ids = new Set([
      profile.model,
      ...textTasks.flatMap((key) => profile.tasks?.[key] ?? []),
      ...(catalogs[profile.id]?.models ?? []),
      ...(catalogs[profile.id]?.other?.map((entry) => entry.id) ?? []),
    ]);
    const matches = [...ids].filter((model) =>
      `${profile.name} ${model}`.toLowerCase().includes(query.trim().toLowerCase()),
    );
    return { profile, matches };
  });
  return (
    <Dialog title={t(tasks[task].label)} close={close}>
      <div className="task-picker">
        <p>
          {task === "auto" || task === "chat"
            ? t("Choose a model that supports tool calling.")
            : t("Choose a model that supports JSON output.")}
        </p>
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
              <small>{fallback(task, directory, settings, t("Off"))}</small>
            </span>
            {!current && <Check />}
          </button>
          {!groups.some((item) => item.matches.length) && (
            <p>{t("No matches. Try another search or load more models.")}</p>
          )}
          {groups.map(({ profile, matches }) => {
            const catalog = catalogs[profile.id];
            return (
              <section key={profile.id}>
                <div className="model-group">
                  <div>
                    <b>{profile.name}</b>
                    <small>{new URL(profile.baseUrl).host}</small>
                  </div>
                  <LoadModels catalog={catalog} load={() => load(profile)} />
                </div>
                {catalog?.error && <p role="alert">{t(catalog.error)}</p>}
                {matches.map((model) => {
                  const unsupported = catalog?.other?.find((entry) => entry.id === model);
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
      </div>
    </Dialog>
  );
}

function TaskRows({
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

  const voice = !!settings.speech || directory.speechDefault;
  return (
    <>
      <section className="model-list">
        <div className="model-section-heading">
          <h2>{t("Models by task")}</h2>
          <button
            type="button"
            className="plain"
            disabled={busy || !textTasks.some((key) => settings.tasks[key])}
            onClick={() => change({ ...settings, tasks: {} })}
          >
            {t("Use defaults")}
          </button>
        </div>
        <div className="model-rows">
          {textTasks.map((task) => {
            const { label, detail, icon: Icon } = tasks[task];
            const selected = settings.tasks[task];
            const connection = directory.models.find((m) => m.id === selected?.id);
            const name =
              connection &&
              (connection.name === connection.model
                ? new URL(connection.baseUrl).host
                : connection.name);
            const id = selected?.model ?? fallback(task, directory, settings, t("Off"));
            return (
              <div className="model-row task-row" key={task}>
                <Icon />
                <div>
                  <b>{t(label)}</b>
                  <p>{t(detail)}</p>
                </div>
                <button
                  type="button"
                  className="task-select"
                  disabled={busy || !directory.models.length}
                  aria-label={`${t(label)} ${t("model")}, ${id}`}
                  title={`${id} · ${name ?? t("Default")}`}
                  onClick={() => pick(task)}
                >
                  <span>
                    {id}
                    <small>{name ?? t("Default")}</small>
                  </span>
                  <ChevronDown />
                </button>
              </div>
            );
          })}
        </div>
        <p>
          {t(
            "Each provider receives the data needed for its task. Individual answers in the assistant require your permission.",
          )}
        </p>
      </section>
      {voice && (
        <section className="model-list">
          <h2>
            <AudioLines />
            {t("Voice and translation")}
          </h2>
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
                  </div>
                  <Dropdown
                    aria-label={t(label)}
                    disabled={busy || !settings.speech}
                    value={settings.voice[task]}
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
        </section>
      )}
    </>
  );
}

export function ModelsPage() {
  const t = useTranslation();

  const [directory, setDirectory] = useState<Directory>();
  const [draft, setDraft] = useState<ModelSettings>();
  const [catalogs, setCatalogs] = useState<Catalogs>({});
  const [editor, setEditor] = useState<Editor>();
  const [removal, remove] = useState<Model>();
  const [task, pick] = useState<TextTask>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const models = directory?.models ?? [];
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
      next.speech === saved.speech &&
      textTasks.every(
        (k) =>
          next.tasks[k]?.id === saved.tasks[k]?.id &&
          next.tasks[k]?.model === saved.tasks[k]?.model,
      ) &&
      JSON.stringify(next.voice) === JSON.stringify(saved.voice);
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
        error: result.models.length
          ? undefined
          : "No models returned. Edit the connection to enter a model ID.",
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
            {t("Add model")}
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
          <div className="model-setup">
            <section className="connections">
              <h2>{t("Connections")}</h2>
              <p>
                {!models.length
                  ? t("Connect a provider to load available models and choose one for each task.")
                  : dirty
                    ? t("Save or discard changes before editing connections.")
                    : t("Load models from a connection to use them in the task list below.")}
              </p>
              {models.length >= 20 && <p>{t("You’ve reached the limit of 20 saved models.")}</p>}
              <div className="model-rows">
                {models.length ? (
                  models.map((item) => {
                    const catalog = catalogs[item.id];
                    return (
                      <div key={item.id} className="model-row connection-row">
                        <Cpu />
                        <div>
                          <b>{item.name}</b>
                          {!!catalog?.models?.length && (
                            <small className="model-badge">
                              {catalog.models.length} {t("chat models")}
                            </small>
                          )}
                          <p>
                            {item.name !== item.model && `${item.model} · `}
                            {new URL(item.baseUrl).host}
                          </p>
                          {catalog?.error && <p role="alert">{t(catalog.error)}</p>}
                        </div>
                        <LoadModels catalog={catalog} load={() => load(item)} />
                        <button
                          className="icon"
                          type="button"
                          disabled={busy || dirty || catalog?.loading}
                          aria-label={`${t("Edit")} ${item.name}`}
                          title={t("Edit, copy or test")}
                          onClick={() => open({ provider: item.provider, existing: item })}
                        >
                          <Pencil />
                        </button>
                        <button
                          className="icon"
                          type="button"
                          disabled={busy || dirty || catalog?.loading}
                          aria-label={`${t("Remove")} ${item.name}`}
                          title={t("Remove")}
                          onClick={() => remove(item)}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <>
                    <button
                      type="button"
                      className="model-row"
                      onClick={() => open({ provider: "sarvam" })}
                    >
                      <Server />
                      <span>
                        {"Sarvam Token Factory"}
                        <small>{t("Chat, survey tools, speech and translation")}</small>
                      </span>
                      <ChevronRight />
                    </button>
                    <button
                      type="button"
                      className="model-row"
                      onClick={() => open({ provider: "custom" })}
                    >
                      <Cable />
                      <span>
                        {t("Custom endpoint")}
                        <small>{t("Custom endpoint · OpenAI compatible")}</small>
                      </span>
                      <ChevronRight />
                    </button>
                  </>
                )}
              </div>
            </section>
            <ModelDefaults directory={directory} settings={settings} busy={busy} change={change} />
          </div>
          <TaskRows
            directory={directory}
            settings={settings}
            busy={busy}
            change={change}
            pick={pick}
          />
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
          onSave={(next, editing, catalog) => {
            const profile =
              next.models.find((m) => !models.some((old) => old.id === m.id)) ?? editor.existing;
            if (profile && catalog.models.length)
              setCatalogs((all) => ({ ...all, [profile.id]: catalog }));
            commit(next, editing ? "Model updated." : "Model saved.");
            setEditor(undefined);
          }}
        />
      )}
      {removal && (
        <Dialog title={t("Remove model?")} close={() => remove(undefined)}>
          <p>
            {t("Remove")} {removal.name} {t("and its saved API key from this account?")}{" "}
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
                void update(`/${removal.id}/delete`, "Model removed.", {});
              }}
            >
              {t("Remove model")}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
