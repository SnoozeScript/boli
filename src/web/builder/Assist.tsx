import "./assist.css";
import {
  ArrowUp,
  ChevronDown,
  FileText,
  Maximize2,
  MessageCircle,
  Mic,
  Minimize2,
  Paperclip,
  Plus,
  Square,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type Discussion,
  instructions,
  type ProposalRequest,
  parseProposal,
} from "../../assistant";
import { comparisons, type Form, fieldNames, type Rule } from "../../builder";
import { speechLocales } from "../../shared";

type LocalModel = {
  availability(): Promise<string>;
  create(): Promise<{ prompt: (s: string) => Promise<string>; destroy: () => void }>;
};
type Dictation = {
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
};
type BrowserAI = {
  LanguageModel?: LocalModel;
  SpeechRecognition?: new () => Dictation;
  webkitSpeechRecognition?: new () => Dictation;
};
type Mode = "auto" | "chat" | "draft";
type Brief = { name: string; text: string };
type Props = {
  open?: boolean;
  form: Form;
  remote?: string;
  generate: (input: ProposalRequest, signal: AbortSignal) => Promise<Form>;
  chat: (input: Discussion, signal: AbortSignal) => Promise<{ content: string }>;
  close: () => void;
  apply: (form: Form) => void;
  expanded: boolean;
  onExpand: () => void;
  initialMode?: "chat" | "draft";
  pageLabel?: string;
  suggestions?: string[];
  modelChoices?: { id: string; name: string }[];
  selectedModel?: string;
  onModelChange?: (id: string) => void;
  localHelp?: (message: string) => string;
};

const limit = 1600;
const starters = [
  "Draft a short feedback survey",
  "Check my questions for bias",
  "Suggest where to add skip logic",
];
export function assistantMode(mode: Mode, input: string, hasBrief: boolean) {
  if (mode !== "auto") return mode;
  if (hasBrief && !input.trim()) return "draft";
  const edit =
    /^(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:draft|write|build|create|generate|make|add|remove|change|edit|rewrite|revise|shorten|replace|reorder|update|design|simplify|turn)\b/i;
  return edit.test(input.trim()) ? "draft" : "chat";
}
export function withBrief(input: string, brief?: Brief) {
  return [input.trim(), brief && `Survey brief\n${brief.text}`].filter(Boolean).join("\n\n");
}
export async function readBrief(file: File): Promise<Brief> {
  if (!/\.(txt|md)$/i.test(file.name)) throw new Error("Choose a .txt or .md survey brief.");
  if (file.size > limit * 4) throw new Error("Choose a shorter brief, up to 1,600 characters.");
  const text = (await file.text()).trim();
  if (!text || text.includes("\0") || text.includes("\uFFFD"))
    throw new Error("Choose a nonempty UTF-8 text file.");
  const brief = { name: file.name, text };
  if (withBrief("", brief).length > limit)
    throw new Error("Shorten your brief to 1,587 characters.");
  return brief;
}

async function localDraft(model: LocalModel, input: ProposalRequest, signal: AbortSignal) {
  const session = await model.create();
  let disposed = false;
  const dispose = () => {
    if (!disposed) session.destroy();
    disposed = true;
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    signal.throwIfAborted();
    const raw = await session.prompt(`${instructions}\n${JSON.stringify(input)}`);
    return parseProposal(raw, input.current.language);
  } finally {
    signal.removeEventListener("abort", dispose);
    dispose();
  }
}

export function ReviewDraft({
  draft,
  changed,
  open,
  discard,
  apply,
}: {
  draft: Form;
  changed: boolean;
  open: boolean;
  discard: () => void;
  apply: (draft: Form) => void;
}) {
  const question = (id: string) =>
    id === "@end" ? "end" : `Q${draft.fields.findIndex((f) => f.id === id) + 1}`;
  const describe = (rules: Rule[], match: string) =>
    rules
      .map((r) =>
        [
          question(r.source),
          comparisons[r.op],
          r.reference ? question(r.reference) : r.values?.join(", ") || r.value,
          r.upper && `to ${r.upper}`,
        ]
          .filter(Boolean)
          .join(" "),
      )
      .join(match === "all" ? " and " : " or ");
  return (
    <section className="sa-review">
      <small>Draft for review · {draft.language}</small>
      <h3>{draft.title}</h3>
      <ol>
        {draft.fields.map((f) => (
          <li key={f.id}>
            {f.text}
            <small>
              {[
                fieldNames[f.kind],
                f.required && "Required",
                f.options.join(", "),
                f.min !== undefined && `min ${f.min}`,
                f.max !== undefined && `max ${f.max}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {!!f.rules.length && <small>Ask when {describe(f.rules, f.match)}</small>}
            {f.requiredIf && (
              <small>Required when {describe(f.requiredIf.rules, f.requiredIf.match)}</small>
            )}
            {f.routes?.map((r, i) => (
              <small key={String(i + 1)}>
                {r.rules.length ? `If ${describe(r.rules, r.match)}` : "Otherwise"} →{" "}
                {question(r.to)}
              </small>
            ))}
          </li>
        ))}
      </ol>
      {changed ? (
        <p role="alert">Your survey changed. Generate a fresh draft before applying.</p>
      ) : (
        <p>
          {open
            ? "Review and save this survey in the builder."
            : "Applying replaces your draft. You can undo it before saving."}
        </p>
      )}
      <div className="sa-row">
        <button type="button" className="plain" onClick={discard}>
          Discard
        </button>
        <button type="button" className="cta" disabled={changed} onClick={() => apply(draft)}>
          {open ? "Open in builder" : "Apply draft"}
        </button>
      </div>
    </section>
  );
}

export function Assist({
  open = true,
  form,
  remote,
  generate,
  chat,
  close,
  apply,
  expanded,
  onExpand,
  initialMode,
  pageLabel,
  suggestions = starters,
  modelChoices,
  selectedModel,
  onModelChange,
  localHelp,
}: Props) {
  const browser = globalThis as BrowserAI;
  const model = browser.LanguageModel;
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const [local, setLocal] = useState("checking");
  const [mode, setMode] = useState<Mode>(initialMode ?? "auto");
  const [prompt, setPrompt] = useState("");
  const [brief, setBrief] = useState<Brief>();
  const [messages, setMessages] = useState<Discussion["messages"]>([]);
  const [proposal, setProposal] = useState<{ draft: Form; request: string; basis: string }>();
  const [busy, setBusy] = useState<"draft" | "chat" | "reading">();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recorder = useRef<Dictation | null>(null);
  const job = useRef<AbortController | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const outgoing = withBrief(prompt, brief);
  const over = outgoing.length > limit;
  const canDraft =
    !!remote || (!!model && ["available", "downloadable", "downloading"].includes(local));
  const canChat = !!remote || !!localHelp;
  const selectedMode = !canChat ? "draft" : !canDraft && mode === "draft" ? "auto" : mode;
  const activeMode = !canDraft && canChat ? "chat" : assistantMode(selectedMode, prompt, !!brief);
  const ready = activeMode === "draft" ? canDraft : canChat;
  const basis = JSON.stringify(form);
  const pending = busy === "draft" || busy === "chat";
  const context = pageLabel || "Survey";
  const last = messages.at(-1)?.content;

  function cancel() {
    job.current?.abort();
    job.current = null;
    setBusy(undefined);
  }
  function reset() {
    cancel();
    recorder.current?.abort();
    recorder.current = null;
    setListening(false);
    setMessages([]);
    setProposal(undefined);
    setError("");
    setPrompt("");
    setBrief(undefined);
    setMode(initialMode ?? "auto");
    text.current?.focus();
  }
  useEffect(
    () => () => {
      job.current?.abort();
      recorder.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!open) {
      job.current?.abort();
      job.current = null;
      setBusy(undefined);
      const current = recorder.current;
      recorder.current = null;
      current?.abort();
      setListening(false);
    } else if (initialMode) setMode(initialMode);
  }, [open, initialMode]);
  useEffect(() => {
    if (remote) return;
    if (!model) {
      setLocal("unavailable");
      return;
    }
    model
      .availability()
      .then(setLocal)
      .catch(() => setLocal("unavailable"));
  }, [remote]);
  useEffect(() => {
    const area = transcript.current;
    if (!area || (!messages.length && !proposal && !pending)) return;
    const latest = area.lastElementChild;
    if (latest) area.scrollTop = Math.min(area.scrollHeight, (latest as HTMLElement).offsetTop);
  }, [messages, proposal, pending]);
  useEffect(() => {
    const area = text.current;
    if (!area) return;
    area.style.height = "auto";
    if (prompt && !pending) area.style.height = `${area.scrollHeight}px`;
  }, [prompt, pending]);

  async function attach(file: File) {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setBusy("reading");
    setError("");
    try {
      const next = await readBrief(file);
      if (!controller.signal.aborted) setBrief(next);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Could not read the brief.");
    } finally {
      if (!controller.signal.aborted) cancel();
    }
  }
  function dictate() {
    if (!Recognizer) return;
    setError("");
    try {
      if (recorder.current) return recorder.current.stop();
      const reader = new Recognizer();
      recorder.current = reader;
      reader.lang = speechLocales[form.language];
      reader.onend = () => {
        if (recorder.current !== reader) return;
        recorder.current = null;
        setListening(false);
        text.current?.focus();
      };
      reader.onerror = () => {
        if (recorder.current === reader)
          setError("Could not hear you. Check microphone access or type your request.");
        reader.onend();
      };
      reader.onresult = (event) => {
        if (recorder.current !== reader) return;
        const words = event.results[0]?.[0]?.transcript;
        if (words) setPrompt((prev) => [prev.trim(), words].filter(Boolean).join(" "));
      };
      setListening(true);
      reader.start();
    } catch {
      recorder.current = null;
      setListening(false);
      setError("Dictation is unavailable. Type your request instead.");
    }
  }
  async function send() {
    if (!ready || job.current || proposal || listening || !outgoing || over) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    const current = { ...form, fields: form.fields.filter((f) => f.text.trim()) };
    setBusy(activeMode);
    setError("");
    try {
      if (activeMode === "chat") {
        const next: Discussion["messages"] = [...messages, { role: "user", content: outgoing }];
        const content =
          !remote && localHelp
            ? localHelp(outgoing)
            : (await chat({ current, messages: next.slice(-7) }, signal)).content;
        if (!signal.aborted) setMessages([...next, { role: "assistant", content }]);
      } else {
        const input = { current, prompt: outgoing };
        const draft = remote
          ? await generate(input, signal)
          : model
            ? await localDraft(model, input, signal)
            : undefined;
        if (!signal.aborted && draft) setProposal({ draft, request: outgoing, basis });
      }
      if (!signal.aborted) {
        setBrief(undefined);
        setPrompt("");
      }
    } catch (e) {
      if (!signal.aborted)
        setError(
          remote && e instanceof Error
            ? e.message
            : "Could not prepare a draft. Try a shorter request.",
        );
    } finally {
      if (!signal.aborted) {
        cancel();
        text.current?.focus();
      }
    }
  }
  const placeholder = listening
    ? "Listening…"
    : selectedMode === "draft"
      ? "Describe your survey…"
      : pageLabel
        ? "Ask about this page…"
        : "Ask about this survey…";
  return (
    <section className="survey-assistant" aria-label="Assistant">
      <div className="sa-header">
        <span className="sa-mark">
          <MessageCircle />
        </span>
        <div className="sa-title">
          <b>Assistant</b>
          <small>On {context}</small>
        </div>
        <button
          type="button"
          className="icon"
          aria-label="New chat"
          title="New chat"
          onClick={reset}
        >
          <Plus />
        </button>
        <button
          type="button"
          className="icon"
          aria-label={expanded ? "Collapse assistant" : "Expand assistant"}
          title={expanded ? "Collapse" : "Expand"}
          onClick={onExpand}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button
          type="button"
          className="icon"
          aria-label="Close assistant"
          title="Close"
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="sa-scroll" ref={transcript} role="log">
        {!messages.length && !proposal && !pending && (
          <div className="sa-empty">
            <h3>
              {pageLabel ? `How can I help with ${context}?` : "How can I help with this survey?"}
            </h3>
            <p>
              {!remote && localHelp && !canDraft
                ? "Ask the built-in guide about this page or connect a model to draft a survey."
                : pageLabel
                  ? "Ask about this page or describe a new survey to review in the builder."
                  : "I can draft questions, check wording and help set up skip logic."}
            </p>
            <div>
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={!!busy || listening}
                  onClick={() => {
                    setPrompt(s);
                    setError("");
                    text.current?.focus();
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((message, i) => (
          <div className={message.role === "user" ? "sa-user" : "sa-reply"} key={String(i + 1)}>
            {message.content}
            {canDraft && i === messages.length - 1 && !busy && !proposal && (
              <button
                className="plain"
                type="button"
                onClick={() => {
                  if (!last || last.length > limit)
                    return setError("Copy a shorter excerpt to use as draft instructions.");
                  setPrompt(last);
                  setMode("draft");
                  setBrief(undefined);
                  setError("");
                  text.current?.focus();
                }}
              >
                Use reply as draft instructions
              </button>
            )}
          </div>
        ))}
        {proposal && (
          <>
            <div className="sa-user">{proposal.request}</div>
            <ReviewDraft
              draft={proposal.draft}
              changed={proposal.basis !== basis}
              open={!!pageLabel}
              discard={() => {
                setProposal(undefined);
                setPrompt(proposal.request);
                setMode("draft");
              }}
              apply={apply}
            />
          </>
        )}
        {pending && (
          <div className="sa-pending">
            <div className="sa-user">{outgoing}</div>
            <p>{busy === "draft" ? "Preparing your draft…" : "Thinking…"}</p>
          </div>
        )}
      </div>
      <form
        className="sa-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {(error || over) && (
          <p role="alert">
            {over
              ? `Shorten your message and brief by ${outgoing.length - limit} characters.`
              : error}
          </p>
        )}
        {!proposal && (
          <div className="sa-box">
            <input
              ref={picker}
              type="file"
              hidden
              accept=".txt,.md"
              aria-label="Survey brief"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void attach(file);
              }}
            />
            {brief && (
              <div className="sa-brief">
                <FileText />
                <span>{brief.name}</span>
                <button
                  className="icon"
                  type="button"
                  disabled={!!busy}
                  aria-label="Remove brief"
                  onClick={() => setBrief(undefined)}
                >
                  <X />
                </button>
              </div>
            )}
            <textarea
              ref={text}
              rows={1}
              aria-label="Message assistant"
              placeholder={placeholder}
              value={pending ? "" : prompt}
              readOnly={!!busy || listening}
              maxLength={limit}
              onChange={(e) => {
                setPrompt(e.target.value);
                setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="sa-row">
              <button
                type="button"
                className="icon"
                aria-label="Attach survey brief"
                title="Attach .txt or .md"
                disabled={!!busy || listening}
                onClick={() => picker.current?.click()}
              >
                <Paperclip />
              </button>
              <div className="sa-mode">
                <select
                  aria-label="Assistant mode"
                  value={selectedMode}
                  disabled={!!busy || !canChat}
                  onChange={(e) => setMode(e.target.value as Mode)}
                >
                  <option value="auto">Auto</option>
                  <option value="chat">Chat</option>
                  <option value="draft" disabled={!canDraft}>
                    Draft
                  </option>
                </select>
                <ChevronDown />
              </div>
              {modelChoices && modelChoices.length > 1 && onModelChange ? (
                <select
                  className="sa-model"
                  aria-label="Assistant model"
                  disabled={!!busy || listening}
                  value={selectedModel ?? ""}
                  title={remote}
                  onChange={(e) => onModelChange(e.target.value)}
                >
                  {!selectedModel && !modelChoices.some((m) => !m.id) && (
                    <option value="">{remote || "Built-in guide"}</option>
                  )}
                  {modelChoices.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <div className="sa-spacer" />
              {Recognizer && (
                <button
                  type="button"
                  className="icon"
                  aria-pressed={listening}
                  aria-label={listening ? "Stop dictation" : "Dictate message"}
                  title={`Browser dictation in ${form.language}`}
                  disabled={!!busy}
                  onClick={dictate}
                >
                  <Mic />
                </button>
              )}
              {pending ? (
                <button
                  type="button"
                  className="sa-send"
                  aria-label="Stop"
                  title="Stop"
                  onClick={cancel}
                >
                  <Square fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="sa-send"
                  aria-label={activeMode === "chat" ? "Send message" : "Generate draft"}
                  title={activeMode === "chat" ? "Send message" : "Generate draft"}
                  disabled={!ready || !outgoing || over || listening || !!busy}
                >
                  <ArrowUp />
                </button>
              )}
            </div>
          </div>
        )}
        <div className="sa-disclosure">
          {remote ? (
            <span
              title={`Your survey, messages and attached brief go to ${remote}. Leave out personal data.`}
            >
              {pageLabel ? "Messages" : "Survey and messages"} go to {remote}
            </span>
          ) : localHelp && activeMode === "chat" ? (
            <span>Built-in guide · No external model</span>
          ) : (
            <span>
              {local === "checking"
                ? "Checking for on-device AI…"
                : !ready
                  ? "Connect a model to get started."
                  : local === "available"
                    ? "Drafts run on this device."
                    : "Drafting downloads an on-device model."}
            </span>
          )}
          <a href="#models">AI models</a>
        </div>
      </form>
    </section>
  );
}
