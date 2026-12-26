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
  const copyName = existing ? `${existing.name.slice(0, 73)} (copy)` : "";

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
            ? `${result.models.length} chat models loaded. Choose one or enter a model ID manually.`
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
      title={copy ? "Copy model" : existing ? "Edit model" : "Add model"}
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
            Provider
            <select
              disabled={copy}
              value={provider}
              onChange={(e) => {
                const next = e.target.value as Provider;
                setProvider(next);
                setDraft(existing?.provider === next ? existing : preset(next));
                resetEndpoint();
              }}
            >
              <option value="sarvam">Sarvam Token Factory</option>
              <option value="custom">Custom endpoint · OpenAI compatible</option>
            </select>
          </label>
          <label>
            Display name
            <input
              value={draft.name}
              maxLength={80}
              autoComplete="off"
              placeholder="Survey assistant"
              required
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <div>
            <label>
              Base URL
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
                {baseUrl && !valid
                  ? "Enter a public HTTPS URL without credentials, query parameters or fragments."
                  : "Use a public HTTPS base URL. Boli appends /chat/completions."}
              </small>
            )}
          </div>
          <div>
            <label>
              API key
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
                    ? "Use the saved key"
                    : keepKey
                      ? "Leave blank to keep the saved key"
                      : "Enter your provider key"
                }
                onChange={(e) => {
                  setKey(e.target.value);
                  if (provider !== "sarvam") setCatalog({ models: [] });
                }}
              />
            </label>
            {existing && !keepKey && <small>Enter a new key for this endpoint.</small>}
            {keepKey && !key && canCopy && (
              <label className="model-copy">
                <input
                  type="checkbox"
                  checked={copy}
                  onChange={(e) => toggleCopy(e.target.checked)}
                />
                Save as a new model with the same key
              </label>
            )}
            {copy && <small>Choose a model ID. The original profile stays unchanged.</small>}
            {firstSarvam && provider === "sarvam" && (
              <small>Boli will also use this key for voice and translation.</small>
            )}
            {existing && !copy && !keepKey && Object.keys(existing.tasks ?? {}).length > 0 && (
              <small>Changing endpoints resets this connection’s task assignments.</small>
            )}
            {existing?.speech && provider !== "sarvam" && (
              <small>{speechFallback(speechDefault)}</small>
            )}
          </div>
          <div className="model-choice">
            <label htmlFor="connection-model">Model ID</label>
            <button
              type="button"
              className="plain"
              disabled={!canDiscover}
              onClick={() => run("discover")}
            >
              {progress === "discover" ? "Loading…" : "Load models"}
            </button>
            <input
              id="connection-model"
              required
              value={draft.model}
              maxLength={180}
              placeholder="Enter the provider’s model ID"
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
                    aria-label="Filter available models"
                    placeholder="Search model IDs"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                )}
                <select
                  aria-label="Available models"
                  value={options.includes(model) && matchesFilter(model) ? model : ""}
                  onChange={(e) => chooseModel(e.target.value)}
                >
                  <option value="" disabled>
                    Choose from {options.filter(matchesFilter).length} chat models
                  </option>
                  {options.filter(matchesFilter).map((id) => (
                    <option key={id} value={id}>
                      {id}
                      {catalog.provisioned?.includes(id) ? " · Provisioned access" : ""}
                    </option>
                  ))}
                  {catalog.other
                    ?.filter((entry) => matchesFilter(entry.id))
                    .map(({ id, label }) => (
                      <option key={id} disabled value={id}>
                        {id} · {label}
                      </option>
                    ))}
                </select>
              </>
            )}
          </div>
          {unsupported && <p role="alert">{unsupported.label}. Select a chat model.</p>}
          {catalog.provisioned?.includes(model) && (
            <small>This model requires provisioned access for your organization.</small>
          )}
          {error && <p role="alert">{error}</p>}
          {note && <p role="status">{note}</p>}
          <small>Testing sends a short prompt to this provider and may incur charges.</small>
          <div className="model-actions">
            <button
              type="button"
              disabled={!ready || !model || !!unsupported}
              onClick={() => run("test")}
            >
              <Radio />
              {progress === "test" ? "Testing…" : "Test connection"}
            </button>
            <button type="button" className="plain" onClick={close}>
              Cancel
            </button>
            <button
              type="submit"
              className="cta"
              disabled={!ready || !model || !name || !!unsupported}
            >
              {progress === "save"
                ? "Saving…"
                : copy
                  ? "Save copy"
                  : existing
                    ? "Save changes"
                    : "Save model"}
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

function fallback(task: TextTask, directory: Directory, settings: ModelSettings) {
  if (task === "report" || task === "turn") {
    if (!settings.speech && !directory.speechDefault) return "Off";
    return task === "report" ? "sarvam-105b" : "sarvam-105b-conversations";
  }
  return (
    directory.models.find((m) => m.id === settings.active)?.model ?? directory.defaultName ?? "Off"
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
  const { models, defaultName, speechDefault } = directory;
  const sarvam = models.filter((m) => m.provider === "sarvam");
  return (
    <section className="model-defaults">
      <label>
        Assistant default
        <select
          aria-label="Default model"
          disabled={busy || !models.length}
          value={settings.active ?? ""}
          onChange={(e) => change({ ...settings, active: e.target.value || null })}
        >
          <option value="">{defaultName ? `Boli default · ${defaultName}` : "Off"}</option>
          {models.map((item) => (
            <option value={item.id} key={item.id}>
              {item.name} · {item.name !== item.model && `${item.model} · `}
              {new URL(item.baseUrl).host}
            </option>
          ))}
        </select>
      </label>
      <label>
        Voice and translation key
        <select
          aria-label="Voice and translation key"
          disabled={busy || !sarvam.length}
          value={settings.speech ?? ""}
          onChange={(e) =>
            change({
              ...settings,
              speech: e.target.value || null,
              voice: e.target.value ? settings.voice : modelSettings([]).voice,
            })
          }
        >
          <option value="">{speechDefault ? "Boli default · Sarvam" : "Off"}</option>
          {sarvam.map((item) => (
            <option value={item.id} key={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        {!sarvam.length && !speechDefault && (
          <small>Add a Sarvam model to enable voice and translation.</small>
        )}
      </label>
    </section>
  );
}

function LoadModels({ catalog, load }: { catalog?: Catalog; load: () => void }) {
  return (
    <button type="button" className="load-models" disabled={catalog?.loading} onClick={load}>
      {catalog?.models?.length ? <RefreshCw /> : <Download />}
      {catalog?.loading ? "Loading…" : catalog?.models?.length ? "Refresh" : "Load models"}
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
    <Dialog title={tasks[task].label} close={close}>
      <div className="task-picker">
        <p>
          {task === "auto" || task === "chat"
            ? "Choose a model that supports tool calling."
            : "Choose a model that supports JSON output."}
        </p>
        <label className="model-search">
          <Search />
          <input
            type="search"
            aria-label="Search models"
            placeholder="Search models and connections"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="task-options">
          <button type="button" aria-pressed={!current} onClick={() => select()}>
            <span>
              Use default<small>{fallback(task, directory, settings)}</small>
            </span>
            {!current && <Check />}
          </button>
          {!groups.some((item) => item.matches.length) && (
            <p>No matches. Try another search or load more models.</p>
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
                {catalog?.error && <p role="alert">{catalog.error}</p>}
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
                      {unsupported && <small>{unsupported.label}</small>}
                      {provisioned && <small>Provisioned access</small>}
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
  const voice = !!settings.speech || directory.speechDefault;
  return (
    <>
      <section className="model-list">
        <div className="model-section-heading">
          <h2>Models by task</h2>
          <button
            type="button"
            className="plain"
            disabled={busy || !textTasks.some((key) => settings.tasks[key])}
            onClick={() => change({ ...settings, tasks: {} })}
          >
            Use defaults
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
            const id = selected?.model ?? fallback(task, directory, settings);
            return (
              <div className="model-row task-row" key={task}>
                <Icon />
                <div>
                  <b>{label}</b>
                  <p>{detail}</p>
                </div>
                <button
                  type="button"
                  className="task-select"
                  disabled={busy || !directory.models.length}
                  aria-label={`${label} model, ${id}`}
                  title={`${id} · ${name ?? "Default"}`}
                  onClick={() => pick(task)}
                >
                  <span>
                    {id}
                    <small>{name ?? "Default"}</small>
                  </span>
                  <ChevronDown />
                </button>
              </div>
            );
          })}
        </div>
        <p>
          Each provider receives the data needed for its task. Individual answers in the assistant
          require your permission.
        </p>
      </section>
      {voice && (
        <section className="model-list">
          <h2>
            <AudioLines />
            Voice and translation
          </h2>
          <p>
            {settings.speech
              ? "Sarvam handles audio and translation. Pro requires access and supports up to 500 characters per clip."
              : "Using the server’s Sarvam settings. Select a personal key to customize these models."}
          </p>
          <div className="model-rows">
            {(Object.keys(voiceTasks) as VoiceTask[]).map((task) => {
              const { label, icon: Icon } = voiceTasks[task];
              return (
                <div className="model-row task-row" key={task}>
                  <Icon />
                  <div>
                    <b>{label}</b>
                  </div>
                  <select
                    aria-label={label}
                    disabled={busy || !settings.speech}
                    value={settings.voice[task]}
                    onChange={(e) =>
                      change({ ...settings, voice: { ...settings.voice, [task]: e.target.value } })
                    }
                  >
                    {voiceOptions[task].map((value) => (
                      <option key={value} value={value}>
                        {voiceLabels[value]}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
            <div className="model-row task-row">
              <Mic />
              <div>
                <b>Speech recognition</b>
              </div>
              <small>Saaras v4</small>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

export function ModelsPage() {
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
      if (!window.confirm("Discard unsaved model settings?")) event.preventDefault();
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
  }, [dirty]);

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
        {dirty && (
          <button type="button" className="plain" disabled={busy} onClick={() => change(saved)}>
            Discard
          </button>
        )}
        <button
          type="button"
          className="cta"
          disabled={busy || !dirty}
          onClick={() => update("/settings", "Model settings saved.", settings)}
        >
          {busy && dirty ? "Saving…" : "Save changes"}
        </button>
      </Toolbar>
      {error && (
        <p role="alert" className="model-feedback">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="model-feedback">
          {notice}
        </p>
      )}
      {!directory ? (
        error ? (
          <button disabled={busy} type="button" onClick={() => update("", "")}>
            Try again
          </button>
        ) : (
          <p>Loading models…</p>
        )
      ) : !directory.available ? (
        <p>
          Model settings are unavailable. Ask your administrator to enable encrypted key storage.
        </p>
      ) : (
        <>
          <div className="model-section-heading">
            <h2>Connections</h2>
            <button
              type="button"
              disabled={busy || dirty || models.length >= 20}
              onClick={() => open({ provider: "sarvam" })}
            >
              <Plus />
              Add model
            </button>
          </div>
          <p>
            {!models.length
              ? "Connect a provider to load available models and choose one for each task."
              : dirty
                ? "Save or discard changes before editing connections."
                : "Load models from a connection to use them in the task list below."}
          </p>
          {models.length >= 20 && <p>You’ve reached the limit of 20 saved models.</p>}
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
                        <small className="model-badge">{catalog.models.length} chat models</small>
                      )}
                      <p>
                        {item.name !== item.model && `${item.model} · `}
                        {new URL(item.baseUrl).host}
                      </p>
                      {catalog?.error && <p role="alert">{catalog.error}</p>}
                    </div>
                    <LoadModels catalog={catalog} load={() => load(item)} />
                    <button
                      className="icon"
                      type="button"
                      disabled={busy || dirty || catalog?.loading}
                      aria-label={`Edit ${item.name}`}
                      title="Edit, copy or test"
                      onClick={() => open({ provider: item.provider, existing: item })}
                    >
                      <Pencil />
                    </button>
                    <button
                      className="icon"
                      type="button"
                      disabled={busy || dirty || catalog?.loading}
                      aria-label={`Remove ${item.name}`}
                      title="Remove"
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
                    Sarvam Token Factory<small>Chat, survey tools, speech and translation</small>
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
                    Custom endpoint<small>OpenAI-compatible Chat Completions</small>
                  </span>
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
          <ModelDefaults directory={directory} settings={settings} busy={busy} change={change} />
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
        <Dialog title="Remove model?" close={() => remove(undefined)}>
          <p>
            Remove {removal.name} and its saved API key from this account?{" "}
            {removal.active &&
              (directory?.defaultName
                ? `The assistant will use ${directory.defaultName}.`
                : "Choose another default to use the assistant again.")}{" "}
            {removal.speech && speechFallback(directory?.speechDefault)}{" "}
            {Object.keys(removal.tasks ?? {}).length > 0 &&
              "Tasks using this connection will return to their defaults."}
          </p>
          <div className="model-actions">
            <button type="button" onClick={() => remove(undefined)}>
              Cancel
            </button>
            <button
              className="model-remove"
              type="button"
              onClick={() => {
                remove(undefined);
                void update(`/${removal.id}/delete`, "Model removed.", {});
              }}
            >
              Remove model
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
