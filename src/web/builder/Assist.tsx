import "./assist.css";
import {
  ArrowLeftFromLine,
  ArrowRightToLine,
  ArrowUp,
  ChevronDown,
  FileText,
  MessageCircle,
  Mic,
  Paperclip,
  Plus,
  Square,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  AssistantProposal,
  AssistantReply,
  Discussion,
  ProposalRequest,
} from "../../assistant";
import { pages } from "../../assistant-pages";
import { comparisons, type Form, fieldNames, type Rule } from "../../builder";
import { speechLocales } from "../../shared";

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
  chat: (input: Discussion, signal: AbortSignal) => Promise<AssistantReply>;
  close: () => void;
  apply: (form: Form) => void;
  expanded: boolean;
  onExpand?: () => void;
  initialMode?: "chat" | "draft";
  pageLabel?: string;
  suggestions?: string[];
  modelChoices?: { id: string; name: string }[];
  selectedModel?: string;
  onModelChange?: (id: string) => void;
};

const limit = 1600;
const starters = [
  "Draft a short feedback survey",
  "Ask about access to drinking water",
  "Create a follow-up survey after a visit",
];
function welcome(mode: Mode, page: string | undefined, editing: boolean, suggestions: string[]) {
  if (mode === "draft") {
    return editing
      ? {
          title: "What would you like to change?",
          detail: "Review a proposed revision before applying it to your survey.",
          prompts: [
            "Shorten the questions for a phone call",
            "Add a closing thank-you",
            "Make the wording more neutral",
          ],
        }
      : {
          title: "What would you like to ask?",
          detail: "Describe who you’re calling and what you want to learn.",
          prompts: starters,
        };
  }
  if (mode === "chat") {
    return {
      title: page ? "What would you like to know?" : "Ask about your survey",
      detail: "Chat can look up information. Switch to Auto to propose survey changes.",
      prompts:
        page === "Dashboard" || page === "Surveys"
          ? [
              "Which surveys have responses?",
              "Summarize my workspace",
              "Review my latest survey for skip logic",
            ]
          : suggestions,
    };
  }
  if (!page && !editing)
    return {
      title: "Start a survey",
      detail: "Describe a topic or attach a brief to draft your first questions.",
      prompts: starters,
    };
  return {
    title: page ? "What would you like to do?" : "How can I help with this survey?",
    detail: page
      ? "Find a survey, explore your results or draft changes for review."
      : "Review questions, refine wording or change how a call branches.",
    prompts: page
      ? suggestions
      : ["Review my survey", "Shorten my questions", "Check my skip logic"],
  };
}
const toolNames: Record<string, string> = {
  workspaceSummary: "Workspace overview",
  listSurveys: "Survey list",
  readSurvey: "Survey details",
  listResponses: "Responses",
  responseSummary: "Response summary",
  listCalls: "Call history",
  listCampaigns: "Campaigns",
  createSurvey: "Created a draft",
  editSurvey: "Proposed edits",
};

function Activity({ steps }: { steps?: string[] }) {
  if (!steps?.length) return null;
  return (
    <small className="sa-activity">
      {steps
        .map((step) => toolNames[step])
        .filter(Boolean)
        .join(" · ")}
    </small>
  );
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

export function ReviewDraft({
  draft,
  source,
  changed,
  open,
  discard,
  apply,
}: {
  draft: Form;
  source?: Form;
  changed: boolean;
  open: boolean;
  discard: () => void;
  apply: (draft: Form) => void;
}) {
  const removed = source?.fields.filter((old) => !draft.fields.some((f) => f.id === old.id)) ?? [];
  function changeLabel(index: number) {
    const item = draft.fields[index];
    if (!source || !item) return;
    const i = source.fields.findIndex((f) => f.id === item.id);
    if (i < 0) return "Added";
    if (JSON.stringify(source.fields[i]) !== JSON.stringify(item)) return "Edited";
    if (i !== index) return `Was Q${i + 1}`;
  }
  const question = (id: string) =>
    id === "@end" ? "end" : `Q${draft.fields.findIndex((f) => f.id === id) + 1}`;
  const describe = (
    rules: Rule[],
    match: string,
    groups: { rules: Rule[]; match: string }[] = [],
  ): string =>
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
      .concat(groups.map((g) => `(${describe(g.rules, g.match)})`))
      .join(match === "all" ? " and " : " or ");
  return (
    <section className="sa-review">
      <small>
        {source?.title ? `Editing ${source.title}` : "Draft for review"} · {draft.language}
      </small>
      <h3>{draft.title}</h3>
      <ol>
        {draft.fields.map((f, index) => (
          <li key={f.id}>
            {f.text}
            <small>
              {[
                changeLabel(index),
                fieldNames[f.kind],
                f.required && "Required",
                f.options.join(", "),
                f.other && "Other allowed",
                f.spokenOptions?.join(", "),
                f.rows?.join(", "),
                f.step && `step ${f.step}`,
                f.min !== undefined && `min ${f.min}`,
                f.max !== undefined && `max ${f.max}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {f.section && <small>Section · {f.section}</small>}
            {f.hint && <small>Hint · {f.hint}</small>}
            {f.guidance && <small>Guidance · {f.guidance}</small>}
            {f.requiredMessage && <small>Required message · {f.requiredMessage}</small>}
            {f.invalidMessage && <small>Validation message · {f.invalidMessage}</small>}
            {f.sectionIf && (
              <small>Section when {describe(f.sectionIf.rules, f.sectionIf.match)}</small>
            )}
            {(!!f.rules.length || !!f.groups?.length) && (
              <small>Ask when {describe(f.rules, f.match, f.groups)}</small>
            )}
            {!!f.checks?.length && (
              <small>Validate · {describe(f.checks, f.checkMatch ?? "all")}</small>
            )}
            {f.calculation && (
              <small>
                {f.calculation.fn} · {f.calculation.sources.map(question).join(", ")}
              </small>
            )}
            {f.defaultValue && <small>Default · {f.defaultValue}</small>}
            {f.requiredIf && (
              <small>Required when {describe(f.requiredIf.rules, f.requiredIf.match)}</small>
            )}
            {f.routes?.map((r, i) => (
              <small key={String(i + 1)}>
                {r.rules.length || r.groups?.length
                  ? `If ${describe(r.rules, r.match, r.groups)}`
                  : "Otherwise"}{" "}
                → {question(r.to)}
              </small>
            ))}
          </li>
        ))}
      </ol>
      {removed.length > 0 && (
        <div className="sa-removed">
          <b>Questions to remove</b>
          {removed.map((f) => (
            <p key={f.id}>{f.text}</p>
          ))}
        </div>
      )}
      {changed ? (
        <p role="alert">Your survey changed. Generate a fresh draft before applying.</p>
      ) : (
        <p>
          {open
            ? source
              ? "Open the changes in the builder to save a separate copy."
              : "Review and save this survey in the builder."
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
  suggestions = [...pages.Builder.suggestions],
  modelChoices,
  selectedModel,
  onModelChange,
}: Props) {
  const browser = globalThis as BrowserAI;
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const [includeAnswers, setIncludeAnswers] = useState(false);
  const [mode, setMode] = useState<Mode>(initialMode ?? "auto");
  const [prompt, setPrompt] = useState("");
  const [brief, setBrief] = useState<Brief>();
  const [messages, setMessages] = useState<Discussion["messages"]>([]);
  const [proposal, setProposal] = useState<
    AssistantProposal & { request: string; basis: string; activity?: string[] }
  >();
  const [activity, setActivity] = useState<Record<number, string[]>>({});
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
  const ready = !!remote;
  const activeMode = mode === "draft" ? "draft" : "chat";
  const basis = JSON.stringify(form);
  const pending = busy === "draft" || busy === "chat";
  const context = pageLabel ? `On ${pageLabel}` : form.title.trim() || "Untitled survey";
  const greeting = welcome(
    mode,
    pageLabel,
    form.fields.some((f) => f.text.trim()),
    suggestions,
  );
  const last = messages.at(-1)?.content;

  function modelsLink(label: string, style?: string) {
    if (pageLabel === "AI models")
      return (
        <button type="button" className={style} onClick={close}>
          Back to AI models
        </button>
      );
    return (
      <a
        className={style}
        href="#models"
        target={pageLabel ? undefined : "_blank"}
        rel="noreferrer"
      >
        {label}
      </a>
    );
  }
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
    setActivity({});
    setIncludeAnswers(false);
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
      if (mode === "draft") {
        const draft = await generate({ current, prompt: outgoing }, signal);
        if (!signal.aborted)
          setProposal({
            draft,
            source: current.fields.length ? current : undefined,
            request: outgoing,
            basis,
          });
      } else {
        const next: Discussion["messages"] = [...messages, { role: "user", content: outgoing }];
        const reply = await chat(
          { current, messages: next.slice(-7), mode, includeAnswers },
          signal,
        );
        if (signal.aborted) return;
        if (reply.proposal) {
          setProposal({
            ...reply.proposal,
            source: reply.proposal.source ?? (current.fields.length ? current : undefined),
            activity: reply.activity,
            request: outgoing,
            basis,
          });
        } else {
          if (reply.activity) setActivity({ ...activity, [next.length]: reply.activity });
          setMessages([...next, { role: "assistant", content: reply.content }]);
        }
      }
      if (!signal.aborted) {
        setBrief(undefined);
        setPrompt("");
      }
    } catch (e) {
      if (!signal.aborted)
        setError(
          e instanceof Error ? e.message : "Could not prepare a draft. Try a shorter request.",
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
    : mode === "draft"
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
          <small title={context}>{context}</small>
        </div>
        {ready && (
          <button
            type="button"
            className="icon"
            aria-label="New chat"
            title="New chat"
            onClick={reset}
          >
            <Plus />
          </button>
        )}
        {onExpand && (
          <button
            type="button"
            className="icon"
            aria-label={expanded ? "Collapse assistant" : "Expand assistant"}
            title={expanded ? "Collapse" : "Expand"}
            onClick={onExpand}
          >
            {expanded ? <ArrowRightToLine /> : <ArrowLeftFromLine />}
          </button>
        )}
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
      {!ready ? (
        <div className="sa-scroll">
          <div className="sa-empty sa-connect">
            <h3>{modelChoices?.length ? "Choose an assistant model" : "Connect a model"}</h3>
            <p>
              Use Sarvam Token Factory or a custom endpoint to work with your surveys, review
              responses and draft changes.
            </p>
            {!!modelChoices?.length && onModelChange && (
              <select
                aria-label="Assistant model"
                value=""
                onChange={(e) => onModelChange(e.target.value)}
              >
                <option value="" disabled>
                  Select a saved model
                </option>
                {modelChoices.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            {modelChoices?.length
              ? modelsLink("Manage models", "view-all")
              : modelsLink("Set up AI models", "cta")}
          </div>
        </div>
      ) : (
        <>
          <div className="sa-scroll" ref={transcript} role="log">
            {!messages.length && !proposal && !pending && (
              <div className="sa-empty">
                <h3>{greeting.title}</h3>
                <p>{greeting.detail}</p>
                <div>
                  {greeting.prompts.map((s) => (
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
                <Activity steps={activity[i]} />
                {message.content}
                {i === messages.length - 1 && !busy && !proposal && (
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
                <Activity steps={proposal.activity} />
                <ReviewDraft
                  source={proposal.source}
                  draft={proposal.draft}
                  changed={proposal.basis !== basis}
                  open={!!pageLabel}
                  discard={() => {
                    setProposal(undefined);
                    setPrompt(proposal.request);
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
                      value={mode}
                      disabled={!!busy}
                      onChange={(e) => setMode(e.target.value as Mode)}
                    >
                      <option value="auto">Auto</option>
                      <option value="chat">Chat</option>
                      <option value="draft">Draft</option>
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
            {!proposal && mode !== "draft" && (
              <label className="sa-permission">
                <input
                  type="checkbox"
                  checked={includeAnswers}
                  disabled={!!busy}
                  onChange={(e) => setIncludeAnswers(e.target.checked)}
                />
                Share individual answers with this model
              </label>
            )}
            <div className="sa-disclosure">
              <span
                title={`Messages, briefs and requested workspace data go to ${remote}. Leave out personal information.`}
              >
                {mode === "draft" ? "Survey and messages" : "Messages and workspace data"} go to{" "}
                {remote}
              </span>
              {modelsLink("AI models")}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
