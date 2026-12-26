import "./builder.css";
import {
  ArrowLeft,
  AudioLines,
  Cable,
  CalendarClock,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  GitBranch,
  Headphones,
  Languages,
  LayoutGrid,
  List,
  MessageCircle,
  Network,
  PanelLeft,
  PanelRight,
  Phone,
  Plus,
  Redo2,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  SquareStack,
  Undo2,
} from "lucide-react";
import { type CSSProperties, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  automatic,
  blank,
  canAskParticipation,
  choices,
  cloneBlock,
  type Field,
  type Form,
  formSchema,
  mapRules,
  move,
  operators,
  phoneCompatible,
  toDraft,
  toForm,
} from "../../builder";
import { hasCalling, hasVoice, languages, type Survey, type Workspace } from "../../shared";
import AssistantDock from "../AssistantDock";
import { useAssistantSession } from "../AssistantSession";
import { authClient } from "../auth";
import { Agent, type Rehearsal } from "./Agent";
import { AgentSetup } from "./AgentSetup";
import { Campaigns } from "./Campaigns";
import { Dialog } from "./Dialog";
import { LogicEditor, questionName } from "./Logic";
import { Panel, useNarrow } from "./Panel";
import { FieldPicker, Question, withType } from "./Question";
import { Section } from "./Section";
import { AudioPreview, Insights, type Rows, Translation } from "./SurveyTools";

const Flow = lazy(() => import("./Flow"));
export default function Studio({
  existing,
  rows,
  live,
  assistant,
  analysis,
  seed,
  onCopy,
  onSave,
  refresh,
  request,
}: {
  existing?: Survey;
  rows: Rows;
  live: boolean;
  assistant: Workspace["assistant"];
  analysis?: Workspace["analysis"];
  seed?: Form;
  onCopy: (survey: Survey) => void;
  onSave: (survey: Survey) => void;
  refresh: () => Promise<void>;
  request: <T>(path: string, body?: unknown, signal?: AbortSignal) => Promise<T>;
}) {
  const [initial] = useState(() =>
    existing ? toForm(existing) : toForm({ title: "", language: "English", questions: [""] }),
  );
  const [form, setForm] = useState(seed ?? initial);
  const { panel: assistantPanel, setPanel: setAssistantPanel } = useAssistantSession();
  function openAssistant(mode: "auto" | "draft") {
    setSheet(undefined);
    setAssistantPanel(mode);
  }
  const [history, setHistory] = useState<Form[]>([]);
  const [future, setFuture] = useState<Form[]>([]);
  const [dialog, setDialog] = useState<
    "translate" | "audio" | "insights" | "campaigns" | "setup" | "section"
  >();
  const narrowLeft = useNarrow("(max-width: 1020px)");
  const narrowRight = useNarrow("(max-width: 769px)");
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(true);
  const [sheet, setSheet] = useState<"left" | "right">();
  const [leftWidth, setLeftWidth] = useState(222);
  const [rightWidth, setRightWidth] = useState(366);
  const showLeft = narrowLeft ? sheet === "left" : left;
  const showRight = !assistantPanel && (narrowRight ? sheet === "right" : right);
  const [translationTarget, setTranslationTarget] = useState<Form["language"]>();
  const [tree, setTree] = useState(false);
  const [tab, setTab] = useState<"logic" | "test" | "tools">("test");
  const [selected, select] = useState(form.fields[0]?.id);
  const [rehearsal, setRun] = useState<Rehearsal>();
  const [step, setStep] = useState<string>();
  useEffect(() => {
    if (!narrowLeft && !narrowRight) setSheet(undefined);
  }, [narrowLeft, narrowRight]);
  function openRight(view: typeof tab) {
    setAssistantPanel(false);
    setTab(view);
    if (narrowRight) setSheet("right");
    else setRight(true);
  }
  function toggleLeft() {
    if (narrowLeft) setSheet(showLeft ? undefined : "left");
    else setLeft(!left);
  }
  const [flow, setFlow] = useState(false);
  const [outline, setOutline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { refetch } = authClient.useSession();
  useEffect(() => {
    if (error) document.querySelector(".studio [role=alert]")?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const fields = form.fields;
  const callable = phoneCompatible(fields);
  const canDial = live && callable && hasCalling(form.language);
  const current = fields.find((f) => f.id === selected) ?? fields[0];
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const saved = existing && !dirty ? existing.id : "";
  const committed = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (committed.current) return;
      e.preventDefault();
      e.returnValue = true;
    };
    const leave = (e: Event) => {
      if (!committed.current && !window.confirm("Leave without saving this survey?"))
        e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("boli:leave", leave);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("boli:leave", leave);
    };
  }, [dirty]);
  useEffect(() => {
    if (!step || flow || narrowRight) return;
    document.getElementById(`field-${step}`)?.scrollIntoView({ block: "nearest" });
  }, [step, flow, narrowRight]);
  const validation = useMemo(() => formSchema.safeParse(form), [form]);
  const valid = validation.data;
  const invalid = validation.error?.issues[0];
  const reason = !form.title.trim()
    ? "Enter a survey name."
    : fields.some((f) => !f.text.trim())
      ? "Write each question."
      : invalid?.code === "custom"
        ? invalid.message
        : "Complete the choices and conditions.";
  function change(patch: Partial<Form>) {
    setHistory([...history.slice(-49), form]);
    setFuture([]);
    setRun(undefined);
    setForm({ ...form, ...patch });
    setError("");
    setNotice("");
  }
  function travel(undo: boolean) {
    const previous = undo ? history : future;
    const next = previous.at(-1);
    if (!next) return;
    setHistory(undo ? history.slice(0, -1) : [...history, form]);
    setFuture(undo ? [...future, form] : future.slice(0, -1));
    setRun(undefined);
    setForm(next);
    setError("");
    setNotice("");
  }
  function focusQuestion(id: string) {
    select(id);
    setSheet(undefined);
    setOutline(false);
    setFlow(false);
    requestAnimationFrame(() =>
      document.getElementById(`field-${id}`)?.querySelector("textarea")?.focus(),
    );
  }
  function insert(index: number, field = blank()) {
    change({ fields: fields.toSpliced(index, 0, field) });
    focusQuestion(field.id);
  }
  const last = fields.at(-1);
  const emptyTail = last?.kind === "text" && !last.text;
  function addType(kind: Field["kind"]) {
    if (emptyTail) {
      if (kind !== last.kind) edit(fields.length - 1, withType(last, kind));
      focusQuestion(last.id);
    } else insert(fields.length, withType(blank(), kind));
  }
  function edit(index: number, next: Field) {
    const original = fields[index];
    if (!original) return;
    const updated = fields.with(index, next);
    // Keep rule references in sync when a choice is relabelled.
    if (
      next.options === original.options &&
      next.kind === original.kind &&
      next.max === original.max
    )
      return change({ fields: updated });
    const before = choices(original),
      after = choices(next);
    const rename = (v: string) =>
      before.length === after.length ? (after[before.indexOf(v)] ?? v) : v;
    if (next.defaultValue && before.includes(next.defaultValue))
      updated[index] = { ...next, defaultValue: rename(next.defaultValue) };
    change({
      fields: updated.map((f) =>
        mapRules(f, (r) => {
          if (r.source !== next.id) return r;
          const op = operators(next).includes(r.op) ? r.op : (operators(next)[0] ?? "answered");
          return { ...r, op, value: rename(r.value), values: r.values?.map(rename) };
        }),
      ),
    });
  }
  function reorder(from: number, to: number) {
    const next = move(fields, from, to);
    if (next === fields) {
      if (from !== to)
        setError("Keep links pointing forward and dependencies before their questions.");
      return;
    }
    change({ fields: next });
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
      await refetch();
    } finally {
      setBusy(false);
    }
  }
  function save() {
    if (!valid || saved) return;
    run(async () => {
      const survey = await request<Survey>("surveys", toDraft(valid));
      committed.current = true;
      onSave(survey);
    });
  }
  return (
    <main className="workspace studio">
      <div className="app-bar builder-bar">
        <div className="builder-id">
          <a href="#surveys" className="icon" title="Back to surveys" aria-label="Back to surveys">
            <ArrowLeft />
          </a>
          <button
            type="button"
            aria-label="Field sidebar"
            title="Toggle field sidebar"
            className="icon"
            aria-expanded={showLeft}
            onClick={toggleLeft}
          >
            <PanelLeft />
          </button>
          <h1>{form.title.trim() || "New survey"}</h1>
          {!saved && <small>Draft</small>}
        </div>
        <div className="mode-switch">
          <button
            type="button"
            aria-label="Editor"
            aria-pressed={!flow}
            onClick={() => setFlow(false)}
          >
            <SquarePen />
            <span>Editor</span>
          </button>
          <button
            type="button"
            aria-label="Flow"
            aria-pressed={flow}
            onClick={() => {
              setFlow(true);
              if (!narrowRight && !step) openRight("logic");
            }}
          >
            <Network />
            <span>Flow</span>
          </button>
        </div>

        <div className="builder-tools">
          <button
            className="icon"
            type="button"
            disabled={!history.length || busy}
            aria-label="Undo"
            title="Undo"
            onClick={() => travel(true)}
          >
            <Undo2 />
          </button>
          <button
            className="icon"
            type="button"
            disabled={!future.length || busy}
            aria-label="Redo"
            title="Redo"
            onClick={() => travel(false)}
          >
            <Redo2 />
          </button>

          {(!showRight || tab === "test") && (
            <button
              type="button"
              className="icon"
              aria-label={showRight ? "Collapse inspector" : "Open inspector"}
              title={showRight ? "Collapse inspector" : "Open inspector"}
              onClick={() => (showRight ? setRight(false) : openRight(tab))}
            >
              <PanelRight />
            </button>
          )}
          {(!showRight || tab !== "test") && (
            <button
              className="try-agent"
              type="button"
              aria-label="Try the agent"
              title="Try the agent"
              onClick={() => openRight("test")}
            >
              <AudioLines />
              <span>Try the agent</span>
            </button>
          )}
          <button
            type="button"
            title="Assistant"
            className="icon assistant-trigger"
            aria-label="Assistant"
            aria-expanded={!!assistantPanel}
            disabled={busy}
            onClick={() => (assistantPanel ? setAssistantPanel(false) : openAssistant("auto"))}
          >
            <MessageCircle />
          </button>
          <button
            type="button"
            className="cta"
            disabled={!valid || !!saved || busy}
            onClick={save}
            title={valid ? undefined : reason}
          >
            {saved && <Check />}
            {saved ? "Saved" : existing ? "Save as copy" : "Save survey"}
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div
        className="studio-body"
        inert={busy}
        style={
          {
            "--inspector-width": `${rightWidth}px`,
            "--fields-width": `${showLeft && !narrowLeft ? leftWidth : 0}px`,
          } as CSSProperties
        }
      >
        {showLeft && (
          <Panel
            side="left"
            label="Field sidebar"
            narrow={narrowLeft}
            width={leftWidth}
            resize={setLeftWidth}
            close={toggleLeft}
          >
            <div className="panel-tabs">
              <button type="button" aria-pressed={!tree} onClick={() => setTree(false)}>
                <LayoutGrid />
                Fields
              </button>
              <button type="button" aria-pressed={tree} onClick={() => setTree(true)}>
                <List />
                Outline
              </button>
            </div>
            <div className="panel-content">
              {tree ? (
                <div className="survey-tree">
                  {fields.map((f, i) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-current={(step ?? current?.id) === f.id}
                      onClick={() => {
                        if (!flow) return focusQuestion(f.id);
                        select(f.id);
                        setSheet(undefined);
                        openRight("logic");
                      }}
                    >
                      <b>{i + 1}</b>
                      <span>{f.text || "Untitled question"}</span>
                      {f.routes?.length || f.rules.length || f.groups?.length || f.sectionIf ? (
                        <GitBranch />
                      ) : null}
                    </button>
                  ))}
                </div>
              ) : (
                <FieldPicker
                  disabled={busy || (!emptyTail && fields.length >= 10)}
                  insert={addType}
                />
              )}
            </div>
            <div className="panel-foot">
              <button
                className="campaign-trigger"
                type="button"
                onClick={() => setDialog("section")}
              >
                <SquareStack />
                Group questions
              </button>
            </div>
          </Panel>
        )}
        <div className={flow ? "canvas" : "question-scroll"}>
          {flow ? (
            <Suspense fallback={<p>Loading flow…</p>}>
              <Flow
                fields={fields}
                edit={edit}
                selected={step ?? current?.id ?? ""}
                select={(id) => {
                  select(id);
                  openRight("logic");
                }}
              />
            </Suspense>
          ) : (
            <fieldset disabled={busy} className="editor">
              <textarea
                rows={1}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (fields[0]) focusQuestion(fields[0].id);
                  }
                }}
                className="survey-title"
                aria-label="Survey name"
                maxLength={100}
                placeholder="Untitled survey"
                value={form.title}
                onChange={(e) => change({ title: e.target.value.replace(/[\r\n]+/g, " ") })}
              />
              <div className="survey-meta">
                <div className="kind-control">
                  <Languages />
                  {form.language}
                  <ChevronDown />
                  <select
                    aria-label="Call language"
                    value={form.language}
                    onChange={(e) => {
                      const language = e.target.value as Form["language"];
                      if (fields.some((f) => f.text.trim())) {
                        if (!valid && assistant === "Sarvam")
                          return setError(`Finish the survey before translating it. ${reason}`);
                        setTranslationTarget(language);
                        setDialog("translate");
                        return;
                      }
                      change({
                        language,
                        fields: fields.map((f) => ({ ...f, spokenOptions: undefined })),
                      });
                    }}
                  >
                    {languages.map((l) => (
                      <option key={l}>{l}</option>
                    ))}
                  </select>
                </div>
                <small>{fields.length} / 10 questions</small>
                {(fields.length > 1 || outline) && (
                  <button
                    className="outline-toggle"
                    aria-label="Compact"
                    title="Compact"
                    type="button"
                    aria-pressed={outline}
                    onClick={() => setOutline(!outline)}
                  >
                    <List />
                    <span>Compact</span>
                  </button>
                )}
                <button
                  className="assist"
                  type="button"
                  disabled={busy}
                  onClick={() => openAssistant("draft")}
                >
                  <Sparkles />
                  Draft with AI
                </button>
              </div>
              {fields.map((f, i) => (
                <Question
                  key={f.id}
                  fields={fields}
                  outline={outline}
                  active={step ? step === f.id : tab === "logic" && showRight && f === current}
                  select={() => select(f.id)}
                  openLogic={() => {
                    select(f.id);
                    openRight("logic");
                  }}
                  focus={() => focusQuestion(f.id)}
                  index={i}
                  change={(field) => edit(i, field)}
                  move={reorder}
                  duplicate={() => insert(i + 1, cloneBlock([f], "")[0])}
                  remove={() => change({ fields: fields.filter((item) => item.id !== f.id) })}
                />
              ))}
              <button
                type="button"
                className="add-field"
                disabled={fields.length >= 10}
                onClick={() => insert(fields.length)}
              >
                <Plus />
                Add question
              </button>
              <button
                type="button"
                className="plain jump-fields"
                onClick={() => {
                  setTree(false);
                  toggleLeft();
                }}
              >
                Choose field type
              </button>
              {!valid && (form.title || fields.some((f) => f.text)) && (
                <p className="validation">{reason}</p>
              )}
              {existing && !saved && (
                <p>Saving a copy keeps earlier responses with the original questions.</p>
              )}
            </fieldset>
          )}
        </div>
        {assistantPanel !== undefined && (
          <AssistantDock
            open={!!assistantPanel}
            form={form}
            screen="Builder"
            view={{
              page: "Builder",
              surveyId: existing?.id,
              selectedQuestionId: step ?? current?.id,
              layout: flow ? "flow" : outline ? "compact" : "questions",
              inspector: tab,
            }}
            initialMode={assistantPanel === "draft" ? "draft" : undefined}
            close={() => setAssistantPanel(false)}
            apply={(proposal) => {
              change(proposal);
              select(proposal.fields[0]?.id);
              if (narrowRight) setAssistantPanel(false);
              setOutline(false);
              setFlow(false);
            }}
          />
        )}
        {showRight && (
          <Panel
            side="right"
            label="Inspector"
            narrow={narrowRight}
            width={rightWidth}
            resize={setRightWidth}
            close={() => (narrowRight ? setSheet(undefined) : setRight(false))}
          >
            <div className="panel-tabs">
              <button type="button" aria-pressed={tab === "test"} onClick={() => setTab("test")}>
                <AudioLines />
                Test
              </button>
              <button type="button" aria-pressed={tab === "logic"} onClick={() => setTab("logic")}>
                <GitBranch />
                Logic
              </button>
              <button type="button" aria-pressed={tab === "tools"} onClick={() => setTab("tools")}>
                <SlidersHorizontal />
                Tools
              </button>
            </div>
            <div className="panel-content" key={tab === "logic" ? current?.id : tab}>
              {tab === "test" && (
                <Agent
                  form={valid ?? form}
                  reason={valid ? undefined : reason}
                  sarvam={assistant === "Sarvam"}
                  interpretation={analysis?.turn}
                  report={analysis?.report}
                  run={rehearsal}
                  setRun={setRun}
                  onStep={setStep}
                  saveTest={
                    saved
                      ? async (id, answers) => {
                          await request(`surveys/${saved}/test-responses`, { id, answers });
                        }
                      : undefined
                  }
                />
              )}
              {tab === "logic" && current && (
                <>
                  <select
                    aria-label="Question to configure"
                    className="logic-source"
                    value={current.id}
                    onChange={(e) => {
                      select(e.target.value);
                      if (!flow)
                        document
                          .getElementById(`field-${e.target.value}`)
                          ?.scrollIntoView({ block: "nearest" });
                    }}
                  >
                    {fields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {questionName(fields, f.id)}
                      </option>
                    ))}
                  </select>
                  {flow && (
                    <>
                      <button
                        type="button"
                        className="edit-in-flow plain"
                        onClick={() => focusQuestion(current.id)}
                      >
                        <SquarePen />
                        Edit question
                      </button>
                      <small>Drag an answer dot to a later question or add a link below.</small>
                    </>
                  )}
                  <LogicEditor
                    key={current.id}
                    fields={fields}
                    field={current}
                    set={(patch) => edit(fields.indexOf(current), { ...current, ...patch })}
                  />
                </>
              )}
              {tab === "tools" && (
                <>
                  <div className="model-tools">
                    <button type="button" disabled={busy} onClick={() => openAssistant("draft")}>
                      <Sparkles />
                      Draft with AI
                    </button>
                    <button type="button" onClick={() => setDialog("section")}>
                      <SquareStack />
                      Group questions
                    </button>
                  </div>
                  {!callable && (
                    <p className="validation">
                      Replace unsupported fields to save and test by phone.
                    </p>
                  )}
                  {assistant !== "Sarvam" && (
                    <p className="validation">
                      For translations and speech, connect Sarvam in{" "}
                      <a className="return-link" href="#models">
                        AI models
                      </a>
                      .
                    </p>
                  )}
                  {assistant === "Sarvam" && (
                    <section className="model-tools">
                      <button
                        type="button"
                        disabled={!valid || busy}
                        onClick={() => {
                          setTranslationTarget(undefined);
                          setDialog("translate");
                        }}
                      >
                        <Languages />
                        Translate survey
                      </button>
                      {hasVoice(form.language) && fields.some((f) => !automatic(f.kind)) && (
                        <button
                          type="button"
                          disabled={!valid || busy}
                          onClick={() => setDialog("audio")}
                        >
                          <Headphones />
                          Questionnaire audio
                        </button>
                      )}
                    </section>
                  )}
                  {saved && (analysis?.report || assistant === "Sarvam") && (
                    <section className="model-tools">
                      <button
                        type="button"
                        disabled={!rows.length || busy}
                        onClick={() => setDialog("insights")}
                      >
                        <ChartNoAxesCombined />
                        Response insights ({rows.length})
                      </button>
                    </section>
                  )}
                  <section className="model-tools">
                    <label>
                      Participation
                      <select
                        className="logic-source"
                        value={fields.some((f) => f.participation) ? "first" : "separate"}
                        disabled={busy}
                        onChange={(event) =>
                          change({
                            fields: fields.map((f, i) => ({
                              ...f,
                              participation:
                                i === 0 && event.target.value === "first" ? true : undefined,
                            })),
                          })
                        }
                      >
                        <option value="separate">Ask before the survey</option>
                        <option value="first" disabled={!canAskParticipation(fields[0])}>
                          Use Q1 for permission
                        </option>
                      </select>
                    </label>
                    <small>
                      {fields[0]?.participation
                        ? "A clear Yes starts the survey. No ends the call. Permission is excluded from response counts."
                        : "The agent asks permission separately. If Q1 already asks for consent, use an unconditional Yes / No question and select it here."}
                    </small>
                  </section>
                  <button type="button" onClick={() => setDialog("setup")}>
                    <Cable />
                    Agent setup
                  </button>
                  {callable && (
                    <button
                      className="campaign-trigger"
                      type="button"
                      onClick={() => setDialog("campaigns")}
                    >
                      <CalendarClock />
                      Call campaigns
                    </button>
                  )}
                  {canDial && saved && (
                    <form
                      className="phone"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        const phone = new FormData(form).get("phone");
                        form.reset();
                        run(async () => {
                          await request(`surveys/${saved}/calls`, {
                            id: crypto.randomUUID(),
                            mode: "phone",
                            phone,
                            consent: true,
                          });
                          await refresh();
                          setNotice("Call submitted. Refresh results after the call.");
                        });
                      }}
                    >
                      <label>
                        Phone number
                        <input
                          name="phone"
                          type="tel"
                          placeholder="+91…"
                          required
                          pattern="[+][1-9][0-9]{7,14}"
                        />
                      </label>
                      <label>
                        <input type="checkbox" required /> This person agreed to receive a call.
                      </label>
                      <button type="submit" disabled={busy}>
                        <Phone />
                        Place paid call
                      </button>
                    </form>
                  )}

                  {canDial && !saved && (
                    <p className="validation">Save your survey to schedule calls.</p>
                  )}
                </>
              )}
            </div>
          </Panel>
        )}
      </div>
      {dialog === "section" && (
        <Section
          fields={fields}
          close={() => setDialog(undefined)}
          apply={(fields) => change({ fields })}
        />
      )}
      {dialog === "setup" && (
        <AgentSetup live={live} form={valid} close={() => setDialog(undefined)} />
      )}
      {dialog === "campaigns" &&
        (canDial && saved ? (
          <Campaigns
            id={saved}
            title={form.title}
            language={form.language}
            survey={toDraft(form)}
            request={request}
            close={() => setDialog(undefined)}
          />
        ) : (
          <Dialog title="Call campaigns" close={() => setDialog(undefined)}>
            <p>
              Schedule a saved survey for a list of people who agreed to receive a call. Sarvam
              places calls within your chosen time window.
            </p>
            {!live && (
              <>
                <h3>Connect Sarvam Voice Agents</h3>
                <p>
                  Only the designated calling account can schedule a campaign. The server needs a
                  published agent version, an outbound number and a Voice Agents key.
                </p>
                <button type="button" onClick={() => setDialog("setup")}>
                  Agent and number setup
                </button>
              </>
            )}
            {!hasCalling(form.language) && (
              <p>
                Voice Agents does not support {form.language} calls. Translate this survey to a
                supported language first.
              </p>
            )}
            {!saved && <p>Save your survey before scheduling.</p>}
            <div className="dialog-actions">
              <button type="button" onClick={() => setDialog(undefined)}>
                Close
              </button>
            </div>
          </Dialog>
        ))}
      {dialog === "translate" && (
        <Translation
          saveCopy={async (translated) => {
            const survey = await request<Survey>("surveys", toDraft(translated));
            onCopy(survey);
            return survey.id;
          }}
          enabled={assistant === "Sarvam" && !!valid}
          initialTarget={translationTarget}
          manual={
            translationTarget
              ? (language) => {
                  change({
                    language,
                    fields: fields.map((f) => ({ ...f, spokenOptions: undefined })),
                  });
                  setDialog(undefined);
                }
              : undefined
          }
          form={valid ?? form}
          close={() => setDialog(undefined)}
          apply={(proposal) => {
            change(proposal);
            setDialog(undefined);
          }}
        />
      )}
      {dialog === "audio" && valid && (
        <AudioPreview form={valid} close={() => setDialog(undefined)} />
      )}
      {dialog === "insights" && valid && (
        <Dialog title="Recent response insights" close={() => setDialog(undefined)}>
          <Insights form={valid} rows={rows} selection={analysis?.report} />
        </Dialog>
      )}
    </main>
  );
}
