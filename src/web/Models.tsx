import "./models.css";
import { Cable, ChevronRight, Cpu, Pencil, Plus, Radio, Server, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "./builder/Dialog";
import { Toolbar } from "./Sidebar";

type Provider = "sarvam" | "custom";
type Model = {
  id: string;
  provider: Provider;
  name: string;
  baseUrl: string;
  model: string;
  active: boolean;
  speech: boolean;
};
type Directory = {
  models: Model[];
  available: boolean;
  defaultName?: string;
  speechDefault: boolean;
};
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
  onSave: (directory: Directory, editing: boolean) => void;
  canCopy?: boolean;
  firstSarvam?: boolean;
  speechDefault?: boolean;
}) {
  const [provider, setProvider] = useState(initial.provider);
  const existing = initial.existing;
  const [draft, setDraft] = useState(existing ?? preset(provider));
  const [key, setKey] = useState("");
  const [copy, setCopy] = useState(false);
  const [options, setOptions] = useState<string[]>([]);
  const [progress, setProgress] = useState<"discover" | "test" | "save">();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const baseUrl = modelRoot(draft.baseUrl);
  const valid = validRoot(baseUrl);
  const keepKey = !!existing && existing.provider === provider && existing.baseUrl === baseUrl;
  const ready = valid && (keepKey || !!key.trim());
  const model = draft.model.trim();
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
    setOptions([]);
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
    if (pending.current || !ready || (action === "save" && (!name || !model))) return;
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
        const result = await request<{ models: string[] }>("/discover", credentials, signal);
        setOptions(result.models);
        setNote(
          result.models.length
            ? "Choose a model from the list or enter an ID manually."
            : "No models returned. Enter a model ID manually.",
        );
      } else if (action === "test") {
        await request("/test", { ...credentials, model }, signal);
        setNote("Connection verified.");
      } else {
        const saved = await request<Directory>("", { ...credentials, name, model }, signal);
        setKey("");
        if (!signal.aborted) onSave(saved, !!existing && !copy);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the endpoint.");
    } finally {
      pending.current = null;
      setProgress(undefined);
    }
  }
  return (
    <Dialog title={copy ? "Copy model" : existing ? "Edit model" : "Add model"} close={close}>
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
                  setOptions([]);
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
            {existing?.speech && provider !== "sarvam" && (
              <small>{speechFallback(speechDefault)}</small>
            )}
          </div>
          <div className="model-choice">
            <label htmlFor="connection-model">Model ID</label>
            <button
              type="button"
              className="plain"
              disabled={!ready}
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
              <select
                aria-label="Available models"
                value={options.includes(model) ? model : ""}
                onChange={(e) => chooseModel(e.target.value)}
              >
                <option value="" disabled>
                  Choose from {options.length} models
                </option>
                {options.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          {note && <p role="status">{note}</p>}
          <small>Testing sends a short prompt to this provider and may incur charges.</small>
          <div className="model-actions">
            <button type="button" disabled={!ready || !model} onClick={() => run("test")}>
              <Radio />
              {progress === "test" ? "Testing…" : "Test connection"}
            </button>
            <button type="button" className="plain" onClick={close}>
              Cancel
            </button>
            <button type="submit" className="cta" disabled={!ready || !model || !name}>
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

export function ModelDefaults({
  directory,
  busy,
  change,
}: {
  directory: Directory;
  busy: boolean;
  change: (path: string, success: string) => void;
}) {
  const { models, defaultName, speechDefault } = directory;
  const sarvam = models.filter((m) => m.provider === "sarvam");
  return (
    <>
      <section className="model-default">
        <div>
          <h2>Assistant model</h2>
          <p>
            The model receives your messages, survey text and requested workspace data. Sharing
            individual answers is optional.
          </p>
        </div>
        <select
          aria-label="Default model"
          disabled={busy || !models.length}
          value={models.find((m) => m.active)?.id ?? ""}
          onChange={(e) => {
            const id = e.target.value;
            change(id ? `/${id}/activate` : "/reset", "Default model updated.");
          }}
        >
          <option value="">{defaultName ? `Boli default · ${defaultName}` : "No assistant"}</option>
          {models.map((item) => (
            <option value={item.id} key={item.id}>
              {item.name} · {item.model} · {item.baseUrl}
            </option>
          ))}
        </select>
      </section>
      <section className="model-default">
        <div>
          <h2>Voice &amp; translation</h2>
          <p>
            {sarvam.length || speechDefault
              ? "Choose a Sarvam key for speech and survey translation. Switching chat models leaves this setting unchanged."
              : "Add a Sarvam model to enable speech and survey translation."}
          </p>
        </div>
        <select
          aria-label="Voice and translation key"
          disabled={busy || !sarvam.length}
          value={sarvam.find((m) => m.speech)?.id ?? ""}
          onChange={(e) => {
            const id = e.target.value;
            change(id ? `/${id}/speech` : "/speech/reset", "Voice and translation updated.");
          }}
        >
          <option value="">{speechDefault ? "Boli default · Sarvam" : "Off"}</option>
          {sarvam.map((item) => (
            <option value={item.id} key={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </section>
    </>
  );
}

export function ModelsPage() {
  const [directory, setDirectory] = useState<Directory>();
  const [editor, setEditor] = useState<Editor>();
  const [removal, remove] = useState<Model>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    request<Directory>("", undefined, abort.signal)
      .then(setDirectory)
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, []);
  function open(initial: Editor) {
    setNotice("");
    setError("");
    setEditor(initial);
  }
  async function change(path: string, success: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await request<Directory>(path, path ? {} : undefined);
      setDirectory(next);
      window.dispatchEvent(new Event("boli:models"));
      setNotice(success);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update settings.");
    } finally {
      setBusy(false);
    }
  }
  const models = directory?.models ?? [];
  return (
    <main className="workspace models">
      <Toolbar>
        <button
          type="button"
          className="cta"
          disabled={busy || !directory?.available || models.length >= 20}
          onClick={() => open({ provider: "sarvam" })}
        >
          <Plus />
          Add model
        </button>
      </Toolbar>
      {error && <p role="alert">{error}</p>}
      {!directory ? (
        error ? (
          <button disabled={busy} type="button" onClick={() => change("", "")}>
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
          <ModelDefaults directory={directory} busy={busy} change={change} />
          {notice && <p role="status">{notice}</p>}
          <section className="model-list">
            <h2>{models.length ? "Saved models" : "Connect a model"}</h2>
            {!models.length && (
              <p>Your first model becomes the default. You can add more and switch at any time.</p>
            )}
            {models.length >= 20 && <p>You’ve reached the limit of 20 saved models.</p>}
            <div className="model-rows">
              {models.length ? (
                models.map((item) => (
                  <div key={item.id} className="model-row">
                    <Cpu />
                    <div>
                      <b>{item.name}</b>
                      {item.active && <small className="model-badge">Assistant</small>}
                      {item.speech && <small className="model-badge">Voice</small>}
                      <p>
                        {item.model} · {item.baseUrl}
                      </p>
                    </div>
                    <button
                      className="icon"
                      type="button"
                      disabled={busy}
                      aria-label={`Edit ${item.name}`}
                      title="Edit, copy or test"
                      onClick={() => open({ provider: item.provider, existing: item })}
                    >
                      <Pencil />
                    </button>
                    <button
                      className="icon"
                      type="button"
                      disabled={busy}
                      aria-label={`Remove ${item.name}`}
                      title="Remove"
                      onClick={() => remove(item)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))
              ) : (
                <>
                  <button
                    type="button"
                    className="model-row"
                    onClick={() => open({ provider: "sarvam" })}
                  >
                    <Server />
                    <span>
                      Sarvam Token Factory<small>{tokenFactory.name}</small>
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
          </section>
        </>
      )}
      {editor && (
        <ModelEditor
          initial={editor}
          canCopy={models.length < 20}
          firstSarvam={!models.some((m) => m.provider === "sarvam")}
          speechDefault={directory?.speechDefault}
          close={() => setEditor(undefined)}
          onSave={(next, editing) => {
            setDirectory(next);
            window.dispatchEvent(new Event("boli:models"));
            setEditor(undefined);
            setNotice(editing ? "Model updated." : "Model saved.");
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
            {removal.speech && speechFallback(directory?.speechDefault)}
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
                void change(`/${removal.id}/delete`, "Model removed.");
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
