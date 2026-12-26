import "./assist.css";
import {
  ArrowLeftFromLine,
  ArrowRightToLine,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  FilePenLine,
  FileText,
  Mic,
  Paperclip,
  Plus,
  Square,
  X,
} from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  AssistantProposal,
  AssistantReply,
  AssistantView,
  Discussion,
  ProposalRequest,
} from "../../assistant";
import type { ChatLocation, ChatTarget, Effort, SavedChat } from "../../assistant-history";
import { pages } from "../../assistant-pages";
import { blank, comparisons, type Form, fieldNames, type Rule } from "../../builder";
import type { ModelProfile } from "../../model-tasks";
import { speechLocales } from "../../shared";
import { surveyWarnings } from "../../survey-audit";
import { AssistantPicker } from "../AssistantPicker";
import { ChatHistory } from "../ChatHistory";
import { extractDocument } from "./document";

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
  saved?: SavedChat;
  activeChat?: string;
  loadChat?: (id?: string) => void;
  onModeChange?: (next: Mode, different: boolean) => void;
  onBoundary?: () => void;
  locked?: boolean;
  open?: boolean;
  form: Form;
  view?: AssistantView;
  remote?: string;
  routes?: Record<Mode, { target?: ChatTarget; remote?: string; binding: { modelId?: string } }>;
  generate: (input: ProposalRequest, signal: AbortSignal) => Promise<Form>;
  chat: (
    input: Discussion,
    signal: AbortSignal,
    progress: (name: string) => void,
  ) => Promise<AssistantReply>;
  close: () => void;
  apply: (form: Form) => void;
  expanded: boolean;
  onExpand?: () => void;
  initialMode?: Mode;
  pageLabel?: string;
  suggestions?: string[];
  modelChoices?: { id: string; name: string }[];
  selectedModel?: string;
  profiles?: ModelProfile[];
  effort?: Effort;
  onEffortChange?: (level?: Effort) => void;
  onModelChange?: (id: string, override?: string) => void;
};

const limit = 1600;
const starters = [
  "Draft a short feedback survey",
  "Plan a community digital skills program",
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
    title: page ? "What’s on your mind?" : "How can I help with this survey?",
    detail: page
      ? "Find a survey, explore your results or draft changes for review."
      : "Review questions, refine wording or change how a call branches.",
    prompts: page
      ? suggestions
      : ["Review my survey", "Shorten this question", "Test my skip logic with sample answers"],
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
  inspectSurvey: "Checked survey logic",
  testSurvey: "Tested a sample path",
  finishSurvey: "Prepared for review",
  createSurvey: "Created a draft",
  editSurvey: "Proposed edits",
};
const progressLabels: Record<string, string> = {
  createSurvey: "Building your survey…",
  editSurvey: "Checking the proposed changes…",
  inspectSurvey: "Reviewing questions and logic…",
  testSurvey: "Testing a sample path…",
  finishSurvey: "Preparing your draft…",
  askUser: "Preparing a question…",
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

export function Thinking({ stage }: { stage: string }) {
  return (
    <p className="sa-thinking" role="status" aria-atomic="true">
      <span className="sa-wave" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="sa-stage" key={stage}>
        {stage}
      </span>
    </p>
  );
}

// Some models still add Markdown emphasis in plain-text replies. Keep all
// provider content as React text, including any HTML-looking fragments.
function replyText(text: string) {
  return text
    .split(/(\*\*[^*\n]+\*\*)/g)
    .map((part, index) => (index % 2 ? <b key={String(index)}>{part.slice(2, -2)}</b> : part));
}

function ReplyActions({ content, reuse }: { content: string; reuse?: () => void }) {
  const [status, setStatus] = useState<"copied" | "failed">();
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(undefined), 1800);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <div className="sa-reply-actions">
      <button
        type="button"
        className="icon"
        aria-label="Copy reply"
        title="Copy reply"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(content);
            setStatus("copied");
          } catch {
            setStatus("failed");
          }
        }}
      >
        {status === "copied" ? <Check /> : <Copy />}
      </button>
      {reuse && (
        <button
          className="icon"
          type="button"
          aria-label="Use reply as draft instructions"
          title="Use reply as draft instructions"
          onClick={reuse}
        >
          <FilePenLine />
        </button>
      )}
      {status && <small role="status">{status === "copied" ? "Copied" : "Couldn’t copy"}</small>}
    </div>
  );
}

export const attachmentPrompt = (mode: Mode) =>
  mode === "chat"
    ? "Summarize this document and suggest topics for a phone survey."
    : "Create a phone survey from this document. Preserve relevant questions, choices and skip logic.";

export async function readBrief(file: File): Promise<Brief> {
  if (/\.(pdf|docx)$/i.test(file.name))
    return { name: file.name, text: await extractDocument(file) };
  if (!/\.(txt|md|csv)$/i.test(file.name))
    throw new Error("Choose a PDF, DOCX, TXT, Markdown or CSV file.");
  if (file.size > 24_000 * 4)
    throw new Error("Choose a shorter document, up to 24,000 characters.");
  const text = (await file.text()).trim();
  if (!text || text.includes("\0") || text.includes("\uFFFD"))
    throw new Error("Choose a nonempty UTF-8 text file.");
  if (text.length > 24_000) throw new Error("Shorten the document to 24,000 characters.");
  return { name: file.name, text };
}

export function ReviewDraft({
  draft,
  source,
  changed,
  open,
  discard,
  apply,
  busy = false,
}: {
  draft: Form;
  source?: Form;
  changed: boolean;
  open: boolean;
  discard: () => void;
  apply: (draft: Form) => void;
  busy?: boolean;
}) {
  const warnings = surveyWarnings(draft);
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
                f.participation && "Participation · Ends on refusal",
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
      {!!warnings.length && (
        <div className="sa-removed">
          <b>Things to check</b>
          {warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}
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
        <button type="button" className="plain" disabled={busy} onClick={discard}>
          Discard
        </button>
        <button
          type="button"
          className="cta"
          disabled={changed || busy}
          onClick={() => apply(draft)}
        >
          {open ? "Open in builder" : "Apply draft"}
        </button>
      </div>
    </section>
  );
}

function locationLabel(location: ChatLocation) {
  return [
    location.page,
    location.title,
    location.question && `Q${location.question}`,
    location.source && (location.source === "phone" ? "Calls" : "Test runs"),
    location.campaign,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function Assist({
  saved,
  activeChat,
  loadChat,
  onModeChange,
  onBoundary,
  locked,
  open = true,
  form,
  view,
  remote: defaultRemote,
  routes,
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
  profiles = [],
  effort,
  onEffortChange,
  onModelChange,
}: Props) {
  const browser = globalThis as BrowserAI;
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const [includeAnswers, setIncludeAnswers] = useState(false);
  const [mode, setMode] = useState<Mode>(initialMode ?? "auto");
  const [prompt, setPrompt] = useState("");
  const [brief, setBrief] = useState<Brief>();
  const [prior, setPrior] = useState(saved?.turns ?? []);
  const [messages, setMessages] = useState<Discussion["messages"]>([]);
  const [proposal, setProposal] = useState<
    AssistantProposal & {
      messageIndex: number;
      request: string;
      basis: string;
      activity?: string[];
    }
  >();
  const [activity, setActivity] = useState<Record<number, string[]>>({});
  const latest = prior.at(-1);
  const [choices, setChoices] = useState<string[] | undefined>(
    latest && !latest.restricted ? latest.choices : undefined,
  );
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState<"draft" | "chat" | "reading">();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recorder = useRef<Dictation | null>(null);
  const job = useRef<AbortController | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const text = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const outgoing = prompt.trim() || (brief && !proposal ? attachmentPrompt(mode) : "");
  const over = outgoing.length > limit;
  const alert = over ? `Shorten your message by ${outgoing.length - limit} characters.` : error;
  const canShare = !proposal && mode !== "draft" && !brief;
  const remote = routes?.[mode].remote ?? defaultRemote;
  const ready = !!remote && !locked;
  const activeMode = mode === "draft" ? "draft" : "chat";
  const basis = JSON.stringify([form, view?.page === "Builder" ? view.surveyId : view]);
  const stale = !!proposal && proposal.basis !== basis;
  const pending = busy === "draft" || busy === "chat";
  const selected =
    view?.page === "Builder" ? form.fields.findIndex((f) => f.id === view.selectedQuestionId) : -1;
  const context = pageLabel ?? (form.title.trim() || "Builder");
  const focus =
    selected >= 0
      ? `Q${selected + 1} · ${form.fields[selected]?.text || "Blank question"}`
      : view?.page === "Responses" && !brief && mode !== "draft"
        ? [
            view.mode === "practice" ? "Test runs" : "Calls",
            view.campaignId ? "This campaign" : view.surveyId ? "Selected survey" : "All surveys",
            `Page ${view.pageNumber}`,
          ].join(" · ")
        : undefined;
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
  function shareAnswers(share: boolean) {
    onBoundary?.();
    setIncludeAnswers(share);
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
    setPrior([]);
    setActivity({});
    setChoices(undefined);
    setIncludeAnswers(false);
    setProposal(undefined);
    setError("");
    setPrompt("");
    setBrief(undefined);
    setMode(initialMode ?? "auto");
    text.current?.focus();
  }
  function switchMode(next: Mode, instructions?: string) {
    const different =
      routes &&
      (routes[next].binding.modelId !== routes[mode].binding.modelId ||
        routes[next].remote !== remote);
    if (different) {
      if (
        (messages.length || prior.length || brief || proposal) &&
        !window.confirm("This mode uses a different model. Start a new chat and clear attachments?")
      )
        return;
      reset();
      setPrompt(prompt);
    }
    if (instructions) setPrompt(instructions);
    onModeChange?.(next, !!different);
    setMode(next);
  }
  // A persistent send is owned by the workspace while pages change.
  const persistent = !!loadChat;
  useEffect(
    () => () => {
      if (!persistent) job.current?.abort();
      recorder.current?.abort();
    },
    [persistent],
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
    }
  }, [open]);
  useLayoutEffect(() => {
    const area = transcript.current;
    if (!area) return;
    if (!prior.length && !messages.length && !proposal && !pending && !brief && !alert) {
      area.scrollTop = 0;
      return;
    }
    if (!following.current && !pending && !alert) return;
    const latest = area.lastElementChild;
    if (latest) area.scrollTop = Math.min(area.scrollHeight, (latest as HTMLElement).offsetTop);
  }, [prior, messages, proposal, pending, brief, alert]);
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
    setBrief(undefined);
    setBusy("reading");
    setError("");
    try {
      const next = await readBrief(file);
      if (!controller.signal.aborted) {
        setBrief(next);
        setIncludeAnswers(false);
        onBoundary?.();
        text.current?.focus();
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Could not read the brief.");
    } finally {
      if (!controller.signal.aborted) cancel();
    }
  }
  function removeBrief() {
    setBrief(undefined);
    onBoundary?.();
    setError("");
  }
  function attachFiles(files: FileList) {
    if (busy || proposal || listening) return;
    if (!files[0] || files.length !== 1) return setError("Attach one document at a time.");
    if (brief) return setError("Remove the current document before attaching another.");
    void attach(files[0]);
  }
  function dictate() {
    if (!Recognizer) return;
    setError("");
    try {
      if (recorder.current) return recorder.current.stop();
      const reader = new Recognizer();
      recorder.current = reader;
      reader.lang = speechLocales[proposal?.draft.language ?? form.language];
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
    if (!ready || job.current || stale || listening || !outgoing || over) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    const first = form.fields[0];
    const empty =
      form.fields.length === 1 &&
      first &&
      JSON.stringify(first) === JSON.stringify(blank("", first.id));
    const current = proposal?.draft ?? (empty ? { ...form, fields: [] } : form);
    const selectedQuestionId = current.fields.find((f) => f.id === form.fields[selected]?.id)?.id;
    following.current = true;
    setBusy(activeMode);
    setProgress("");
    setError("");
    try {
      if (mode === "draft") {
        const draft = await generate(
          { current, selectedQuestionId, prompt: outgoing, document: brief?.text },
          signal,
        );
        if (!signal.aborted)
          setProposal({
            draft,
            source: proposal ? proposal.source : current.fields.length ? current : undefined,
            messageIndex: messages.length,
            request: outgoing,
            basis,
          });
      } else {
        const next: Discussion["messages"] = [...messages, { role: "user", content: outgoing }];
        const reply = await chat(
          {
            current,
            reviewing: !!proposal,
            view:
              view?.page === "Builder" ? { ...view, selectedQuestionId } : brief ? undefined : view,
            messages: next.slice(-1),
            mode,
            includeAnswers,
            document: brief?.text,
          },
          signal,
          (name) => {
            if (!signal.aborted)
              setProgress(
                progressLabels[name] ??
                  (toolNames[name] ? `Checking ${toolNames[name]?.toLowerCase()}…` : ""),
              );
          },
        );
        if (signal.aborted) return;
        setChoices(reply.choices);
        if (reply.proposal) {
          setProposal({
            ...reply.proposal,
            source: proposal
              ? proposal.source
              : (reply.proposal.source ?? (current.fields.length ? current : undefined)),
            activity: [...new Set([...(proposal?.activity ?? []), ...(reply.activity ?? [])])],
            messageIndex: messages.length,
            request: outgoing,
            basis,
          });
        } else {
          if (reply.activity) setActivity({ ...activity, [next.length]: reply.activity });
          setMessages([...next, { role: "assistant", content: reply.content }]);
        }
      }
      if (!signal.aborted) {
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
        if (following.current) text.current?.focus({ preventScroll: true });
      }
    }
  }
  const entries = messages.map((message, i) => (
    <div
      className={message.role === "user" ? "sa-user" : "sa-reply sa-arrival"}
      key={String(i + 1)}
    >
      <Activity steps={activity[i]} />
      {message.role === "assistant" ? replyText(message.content) : message.content}
      {message.role === "assistant" && (
        <ReplyActions
          content={message.content}
          reuse={
            i === messages.length - 1 && !busy && !proposal && !choices
              ? () => {
                  if (!last || last.length > limit)
                    return setError("Copy a shorter excerpt to use as draft instructions.");
                  switchMode("draft", last);
                  setError("");
                  text.current?.focus();
                }
              : undefined
          }
        />
      )}
    </div>
  ));
  const placeholder = listening
    ? "Listening…"
    : brief
      ? mode === "chat"
        ? "Ask about this document…"
        : "Describe your survey or send to draft…"
      : mode === "draft"
        ? "Describe your survey…"
        : pageLabel
          ? "Ask about this page…"
          : "Ask about this survey…";
  return (
    <section className="survey-assistant" aria-label="Assistant">
      <div className="sa-header">
        <div className="sa-title">
          <span className="sa-mark" aria-hidden="true" />
          Assistant
        </div>
        {loadChat && (
          <ChatHistory active={activeChat} select={loadChat} disabled={!!busy || listening} />
        )}
        {(ready || locked) && (
          <button
            type="button"
            className="icon"
            aria-label="New chat"
            title="New chat"
            onClick={() => {
              reset();
              loadChat?.();
            }}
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
      {!ready && !locked ? (
        <div className="sa-scroll">
          <div className="sa-empty sa-connect">
            <h3>{modelChoices?.length ? "Choose an assistant model" : "Connect a model"}</h3>
            <p>
              Use Sarvam Token Factory or a custom endpoint to work with your surveys, review
              responses and draft changes.
            </p>
            {routes && Object.values(routes).some((item) => item.remote) && (
              <select
                aria-label="Assistant mode"
                value={mode}
                onChange={(e) => switchMode(e.target.value as Mode)}
              >
                <option value="auto">Auto</option>
                <option value="chat">Chat</option>
                <option value="draft">Draft</option>
              </select>
            )}
            {!!modelChoices?.length && onModelChange && (
              <select
                aria-label="Assistant model"
                value=""
                onChange={(e) => onModelChange(e.target.value)}
              >
                <option value="" disabled>
                  Select a saved model
                </option>
                {modelChoices
                  .filter((m) => m.id)
                  .map((m) => (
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
          <div
            className="sa-scroll"
            ref={transcript}
            role="log"
            onScroll={(event) => {
              const area = event.currentTarget;
              following.current = area.scrollHeight - area.clientHeight - area.scrollTop < 48;
            }}
          >
            {prior.map((exchange, i) => {
              const label = locationLabel(exchange.location);
              const previous = prior[i - 1];
              const draft = exchange.draft;
              return (
                <Fragment key={String(i + 1)}>
                  {(!previous ||
                    locationLabel(previous.location) !== label ||
                    previous.location.surveyId !== exchange.location.surveyId) && (
                    <small className="sa-location">{label}</small>
                  )}
                  <div className="sa-user">{exchange.prompt}</div>
                  <div className="sa-reply">
                    <Activity steps={exchange.activity} />
                    {exchange.proposalTitle
                      ? `Proposed · ${exchange.proposalTitle}`
                      : replyText(exchange.content)}
                    {!exchange.proposalTitle && <ReplyActions content={exchange.content} />}
                    {draft && (
                      <details className="sa-previous">
                        <summary>View previous draft</summary>
                        <ol>
                          {draft.fields.map((f) => (
                            <li key={f.id}>{f.text}</li>
                          ))}
                        </ol>
                        {pageLabel && (
                          <button
                            type="button"
                            disabled={!!busy || listening}
                            className="plain"
                            onClick={() => apply(draft)}
                          >
                            Open as new survey
                          </button>
                        )}
                      </details>
                    )}
                  </div>
                </Fragment>
              );
            })}
            {latest &&
              (latest.location.page !== (pageLabel ?? "Builder") ||
                (view && "surveyId" in view && view.surveyId !== latest.location.surveyId)) && (
                <small className="sa-location">Now · {context}</small>
              )}
            {locked && (
              <p role="alert">
                The model for this chat has changed or is unavailable. Start a new chat to use your
                current settings.
              </p>
            )}
            {!locked && !prior.length && !messages.length && !proposal && !pending && !brief && (
              <div className="sa-empty">
                <h3>{greeting.title}</h3>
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
            {entries.slice(0, proposal?.messageIndex)}
            {proposal && (
              <>
                <div className="sa-user">
                  {brief && <small className="sa-source">{brief.name}</small>}
                  {proposal.request}
                </div>
                <Activity steps={proposal.activity} />
                <ReviewDraft
                  source={proposal.source}
                  draft={proposal.draft}
                  changed={stale}
                  busy={!!busy || listening}
                  open={!!pageLabel}
                  discard={() => {
                    setProposal(undefined);
                    setChoices(undefined);
                    setPrompt(proposal.request);
                  }}
                  apply={(draft) => {
                    apply(draft);
                    // Leave the review state before the new form becomes the
                    // next editing target. Restore all the refinement turns.
                    setProposal(undefined);
                    setChoices(undefined);
                    if (!pageLabel && activeChat) loadChat?.(activeChat);
                  }}
                />
              </>
            )}
            {proposal && entries.slice(proposal.messageIndex)}
            {!locked && choices && !pending && !stale && (
              <fieldset className="sa-choices" aria-label="Suggested replies">
                {choices.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    className="plain"
                    disabled={!!busy || listening}
                    onClick={() => {
                      setPrompt(choice);
                      setError("");
                      text.current?.focus();
                    }}
                  >
                    {choice}
                  </button>
                ))}
              </fieldset>
            )}
            {brief && !proposal && !pending && (
              <div className="sa-document">
                <details open={!messages.length}>
                  <summary>
                    Extracted text · {brief.text.length.toLocaleString()} characters
                  </summary>
                  <p dir="auto">{brief.text}</p>
                </details>
                <small>
                  Only the text goes to the model with each message. Remove the file to resume
                  workspace lookups.
                </small>
                {!prompt.trim() && (
                  <button
                    className="plain"
                    type="button"
                    onClick={() => {
                      setPrompt(attachmentPrompt(mode));
                      text.current?.focus();
                    }}
                  >
                    {mode === "chat"
                      ? "Summarize this document"
                      : "Draft a survey from this document"}
                  </button>
                )}
              </div>
            )}
            {pending && (
              <div className="sa-pending">
                <div className="sa-user">{outgoing}</div>
                <Thinking
                  stage={busy === "draft" ? "Preparing your draft…" : progress || "Thinking…"}
                />
              </div>
            )}
            {alert && <p role="alert">{alert}</p>}
          </div>
          <form
            className="sa-form"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) e.preventDefault();
            }}
            onDrop={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              attachFiles(e.dataTransfer.files);
            }}
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            {!locked && !stale && (
              <div className="sa-box">
                <input
                  ref={picker}
                  type="file"
                  hidden
                  accept=".pdf,.docx,.txt,.md,.csv"
                  aria-label="Survey brief"
                  onChange={(e) => {
                    if (e.target.files?.length) attachFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                {busy === "reading" && <small role="status">Reading document…</small>}
                {proposal ? (
                  <small className="sa-focus">Refining · {proposal.draft.title}</small>
                ) : (
                  focus && (
                    <small className="sa-focus" title={focus}>
                      {focus}
                    </small>
                  )
                )}
                {canShare && includeAnswers && (
                  <button
                    type="button"
                    className="sa-sharing"
                    aria-label="Stop sharing individual answers"
                    disabled={!!busy}
                    onClick={() => shareAnswers(false)}
                  >
                    Sharing answers <X aria-hidden="true" />
                  </button>
                )}
                {brief && !proposal && (
                  <div className="sa-brief">
                    <FileText />
                    <span title={brief.name}>{brief.name}</span>
                    <button
                      className="icon"
                      type="button"
                      disabled={!!busy}
                      aria-label="Remove document"
                      onClick={removeBrief}
                    >
                      <X />
                    </button>
                  </div>
                )}
                <textarea
                  ref={text}
                  rows={1}
                  aria-label="Message assistant"
                  placeholder={proposal ? "Ask for a change before applying…" : placeholder}
                  value={pending ? "" : prompt}
                  readOnly={!!busy || listening}
                  maxLength={limit}
                  onPaste={(e) => {
                    if (busy || listening) return;
                    if (e.clipboardData.files.length) {
                      e.preventDefault();
                      return attachFiles(e.clipboardData.files);
                    }
                    const pasted = e.clipboardData.getData("text/plain");
                    const { selectionStart, selectionEnd } = e.currentTarget;
                    if (prompt.length - (selectionEnd - selectionStart) + pasted.length <= limit)
                      return;
                    // A native textarea silently truncates long questionnaires at maxLength.
                    e.preventDefault();
                    if (brief)
                      return setError("Remove the current document before pasting a long text.");
                    if (proposal || pasted.length <= limit)
                      return setError("Shorten your message before pasting.");
                    void attach(new File([pasted], "Pasted text.txt", { type: "text/plain" }));
                  }}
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
                    hidden={!!proposal}
                    title={
                      brief
                        ? "Remove the current document first"
                        : "Attach PDF, Word (.docx), TXT, Markdown or CSV"
                    }
                    disabled={!!busy || listening || !!brief || !!proposal}
                    onClick={() => picker.current?.click()}
                  >
                    <Paperclip />
                  </button>
                  <div className="sa-mode">
                    <select
                      aria-label="Assistant mode"
                      title={greeting.detail}
                      value={mode}
                      disabled={!!busy || !!proposal}
                      onChange={(e) => switchMode(e.target.value as Mode)}
                    >
                      <option value="auto">Auto</option>
                      <option value="chat">Chat</option>
                      <option value="draft">Draft</option>
                    </select>
                    <ChevronDown />
                  </div>
                  {remote && (
                    <AssistantPicker
                      target={routes?.[mode].target}
                      remote={remote}
                      profiles={profiles}
                      choices={modelChoices ?? []}
                      selection={selectedModel ?? ""}
                      disabled={!!busy || listening || !!proposal}
                      effort={effort}
                      onEffortChange={onEffortChange}
                      canShare={canShare}
                      sharing={includeAnswers}
                      share={shareAnswers}
                      manage={modelsLink("Manage models", "sa-models-link")}
                      choose={(id, override) => {
                        if (!onModelChange) return false;
                        if (
                          (activeChat || brief) &&
                          !window.confirm(
                            "Switch models and start a new chat? Previous messages stay in Chat history. Attachments will be cleared.",
                          )
                        )
                          return false;
                        reset();
                        setPrompt(prompt);
                        setMode(mode);
                        onModelChange(id, override);
                        return true;
                      }}
                    />
                  )}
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
          </form>
        </>
      )}
    </section>
  );
}
