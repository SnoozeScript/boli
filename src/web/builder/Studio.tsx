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

import { AssistantTrigger } from "../AssistantTrigger";
import { Dropdown } from "../Dropdown";
import { LanguagePicker, surveyOptions, useTranslation } from "../Language";
import "./builder.css";
import {
  ArrowLeft,
  AudioLines,
  Cable,
  CalendarClock,
  ChartNoAxesCombined,
  ChevronDown,
  GitBranch,
  Globe,
  Headphones,
  Languages,
  LayoutGrid,
  List,
  Network,
  PanelLeft,
  PanelRight,
  Phone,
  Plus,
  Redo2,
  SlidersHorizontal,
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
import {
  hasCalling,
  hasVoice,
  languages,
  type Survey,
  surveyLanguages,
  surveyVersion,
  type Workspace,
} from "../../shared";
import { scriptMismatches } from "../../survey-language";
import { ActionButton, ActionTip } from "../ActionTip";
import AssistantDock from "../AssistantDock";
import { useAssistantSession } from "../AssistantSession";
import { authClient } from "../auth";
import { CallPreviewNotice, DirectCall } from "../DirectCall";
import { WorkspaceTour } from "../WorkspaceTour";
import { Agent, type Rehearsal } from "./Agent";
import { AgentSetup } from "./AgentSetup";
import { Campaigns } from "./Campaigns";
import { Dialog } from "./Dialog";
import { LogicEditor, questionName } from "./Logic";
import { SlidingTabs, StudioFrame, useQuestionMotion } from "./Motion";
import { Panel, useNarrow } from "./Panel";
import { FieldPicker, Question, withType } from "./Question";
import { Section } from "./Section";
import { AudioPreview, Insights, type Rows, Translation } from "./SurveyTools";

const Flow = lazy(() => import("./Flow"));
function DraftIcon() {
  return (
    <span aria-hidden="true" className="draft-wave">
      <i />
      <i />
      <i />
    </span>
  );
}

export default function Studio({
  existing,
  rows,
  live,
  callPause,
  agent,
  assistant,
  analysis,
  seed,
  onSurvey,
  onSave,
  onUpdate,
  request,
}: {
  existing?: Survey;
  rows: Rows;
  live: boolean;
  callPause?: Workspace["callPause"];
  agent?: Workspace["liveAgent"];
  assistant: Workspace["assistant"];
  analysis?: Workspace["analysis"];
  seed?: Form;
  onSurvey: (survey: Survey) => void;
  onSave: (survey: Survey) => void;
  onUpdate: (call: Workspace["calls"][number]) => void;
  request: <T>(path: string, body?: unknown, signal?: AbortSignal) => Promise<T>;
}) {
  const t = useTranslation();

  const initial = useMemo(
    () =>
      existing ? toForm(existing) : toForm({ title: "", language: "English", questions: [""] }),
    [existing],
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
    "translate" | "audio" | "insights" | "campaigns" | "direct" | "setup" | "section"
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
  const [tree, setTree] = useState(false);
  const [tab, setTab] = useState<"logic" | "test" | "tools">("test");
  const testTab = useRef<HTMLButtonElement>(null);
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
  const { refetch } = authClient.useSession();
  useEffect(() => {
    if (error) document.querySelector(".studio [role=alert]")?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const fields = form.fields;
  const mismatches = useMemo(() => scriptMismatches(form), [form]);
  const questions = useQuestionMotion();
  const callable = phoneCompatible(fields);
  const canDial = live && callable && hasCalling(form.language);
  const current = fields.find((f) => f.id === selected) ?? fields[0];
  const version = surveyVersion(existing, form.language);
  const baseline = version ? toForm(version) : initial;
  const changedQuestions =
    form.language !== baseline.language ||
    JSON.stringify(form.fields) !== JSON.stringify(baseline.fields);
  const dirty = changedQuestions || form.title !== baseline.title;
  const rename = version && dirty && !changedQuestions ? version : undefined;
  const saveLabel = rename ? "Save changes" : existing ? "Save as copy" : "Save survey";
  const saved = existing && !dirty ? existing.id : "";
  const available = saved && existing ? surveyLanguages(existing) : [];
  const multilingual = available.length > 1;
  const campaignLanguage = hasCalling(form.language) ? form.language : available.find(hasCalling);
  const committed = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (committed.current) return;
      e.preventDefault();
      e.returnValue = true;
    };
    const leave = (e: Event) => {
      if (!committed.current && !window.confirm(t("Leave without saving this survey?")))
        e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("boli:leave", leave);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("boli:leave", leave);
    };
  }, [dirty, t]);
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
  async function renameSurvey(original: Survey, translations?: Form[]) {
    const updated = await request<Survey>(`surveys/${original.id}/rename`, {
      language: original.language,
      previousTitle: original.title,
      title: form.title.trim(),
      translations,
    });
    onSurvey(updated);
    setForm((current) => (current === form ? { ...current, title: form.title.trim() } : current));
  }
  async function saveTranslations(translations: Form[]) {
    if (!valid) throw new Error("Finish the survey before translating it.");
    if (rename) return renameSurvey(rename, translations);
    if (saved) {
      const updated = await request<Survey>(`surveys/${saved}/translations`, { translations });
      onSurvey(updated);
    } else {
      const survey = await request<Survey>("surveys", { ...toDraft(valid), translations });
      committed.current = true;
      onSave(survey);
    }
  }
  const [translationTarget, setTranslationTarget] = useState<Form["language"]>();
  function openTranslation() {
    setTranslationTarget(undefined);
    if (!valid && assistant === "Sarvam")
      return setError(`${t("Finish the survey before translating it.")} ${t(reason)}`);
    setDialog("translate");
  }
  function change(patch: Partial<Form>) {
    if (patch.fields && patch.fields.length !== fields.length) questions.capture();
    setHistory([...history.slice(-49), form]);
    setFuture([]);
    setRun(undefined);
    setForm({ ...form, ...patch });
    setError("");
  }
  function travel(undo: boolean) {
    const previous = undo ? history : future;
    const next = previous.at(-1);
    if (!next) return;
    if (
      next.fields.length !== fields.length ||
      next.fields.some((field, i) => field.id !== fields[i]?.id)
    )
      questions.capture();
    setHistory(undo ? history.slice(0, -1) : [...history, form]);
    setFuture(undo ? [...future, form] : future.slice(0, -1));
    setRun(undefined);
    setForm(next);
    setError("");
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
    questions.capture();
    change({ fields: next });
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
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
      if (rename) return renameSurvey(rename);
      const survey = await request<Survey>("surveys", toDraft(valid));
      committed.current = true;
      onSave(survey);
    });
  }
  return (
    <StudioFrame>
      <div className="app-bar builder-bar">
        <div className="builder-id">
          <ActionTip label={t("Back to surveys")}>
            <a href="/surveys" className="icon" aria-label={t("Back to surveys")}>
              <ArrowLeft />
            </a>
          </ActionTip>
          <ActionButton
            type="button"
            aria-label={t("Field sidebar")}
            title={t("Toggle field sidebar")}
            className="icon"
            aria-expanded={showLeft}
            onClick={toggleLeft}
          >
            <PanelLeft />
          </ActionButton>
          {flow && <WorkspaceTour guide="flow" compact auto />}
          <h1 dir="auto">{form.title.trim() || t("New survey")}</h1>
          {!saved && <small>{t("Draft")}</small>}
        </div>
        <SlidingTabs className="mode-switch" value={flow}>
          <ActionButton
            type="button"
            aria-label={t("Editor")}
            aria-pressed={!flow}
            onClick={() => setFlow(false)}
          >
            <SquarePen />
            <span>{t("Editor")}</span>
          </ActionButton>
          <ActionButton
            type="button"
            aria-label={t("Flow")}
            aria-pressed={flow}
            onClick={() => {
              setFlow(true);
              if (!narrowRight && !step) openRight("logic");
            }}
          >
            <Network />
            <span>{t("Flow")}</span>
          </ActionButton>
        </SlidingTabs>

        <div className="builder-tools">
          <LanguagePicker iconOnly />
          <ActionButton
            className="icon"
            type="button"
            disabled={!history.length || busy}
            data-action="undo"
            aria-label={t("Undo")}
            onClick={() => travel(true)}
          >
            <Undo2 />
          </ActionButton>
          <ActionButton
            className="icon"
            type="button"
            disabled={!future.length || busy}
            data-action="redo"
            aria-label={t("Redo")}
            onClick={() => travel(false)}
          >
            <Redo2 />
          </ActionButton>

          <ActionButton
            type="button"
            className="icon"
            data-action="inspect"
            aria-expanded={showRight}
            aria-label={showRight ? t("Collapse inspector") : t("Open inspector")}
            onClick={() =>
              showRight ? (narrowRight ? setSheet(undefined) : setRight(false)) : openRight(tab)
            }
          >
            <PanelRight />
          </ActionButton>

          <ActionButton
            className="try-agent"
            aria-pressed={showRight && tab === "test"}
            type="button"
            aria-label={t("Try the agent")}
            onClick={() => {
              openRight("test");
              if (showRight) testTab.current?.focus();
            }}
          >
            <AudioLines />
            <span>{t("Try the agent")}</span>
          </ActionButton>
          <AssistantTrigger
            expanded={!!assistantPanel}
            disabled={busy}
            onClick={() => (assistantPanel ? setAssistantPanel(false) : openAssistant("auto"))}
          />
          <button
            type="button"
            className="cta"
            disabled={busy || (saved ? !current : !valid)}
            onClick={() => {
              if (!saved) return save();
              if (current) focusQuestion(step ?? current.id);
            }}
            title={saved ? t("Edit question") : valid ? undefined : t(reason)}
          >
            {saved && <SquarePen />}
            {saved ? t("Edit") : t(saveLabel)}
          </button>
        </div>
      </div>
      {error && <p role="alert">{t(error)}</p>}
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
        <Panel
          open={showLeft}
          side="left"
          label={t("Field sidebar")}
          narrow={narrowLeft}
          width={leftWidth}
          resize={setLeftWidth}
          close={toggleLeft}
        >
          <SlidingTabs className="panel-tabs" value={tree}>
            <button type="button" aria-pressed={!tree} onClick={() => setTree(false)}>
              <LayoutGrid />
              {t("Fields")}
            </button>
            <button type="button" aria-pressed={tree} onClick={() => setTree(true)}>
              <List />
              {t("Outline")}
            </button>
          </SlidingTabs>
          <div className="panel-content" hidden={!tree}>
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
                  <span>{f.text || t("Untitled question")}</span>
                  {f.routes?.length || f.rules.length || f.groups?.length || f.sectionIf ? (
                    <GitBranch />
                  ) : null}
                </button>
              ))}
            </div>
          </div>
          <div className="panel-content" hidden={tree}>
            <FieldPicker disabled={busy || (!emptyTail && fields.length >= 10)} insert={addType} />
          </div>
          <div className="panel-foot">
            <WorkspaceTour guide="fields" compact />
            <button className="campaign-trigger" type="button" onClick={() => setDialog("section")}>
              <SquareStack />
              {t("Group questions")}
            </button>
          </div>
        </Panel>
        <div className={flow ? "canvas" : "question-scroll"}>
          {flow ? (
            <Suspense fallback={<p>{t("Loading flow…")}</p>}>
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
            <fieldset ref={questions.editor} disabled={busy} className="editor">
              <textarea
                rows={1}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (fields[0]) focusQuestion(fields[0].id);
                  }
                }}
                className="survey-title"
                dir="auto"
                aria-label={t("Survey name")}
                maxLength={100}
                placeholder={t("Untitled survey")}
                value={form.title}
                onChange={(e) => change({ title: e.target.value.replace(/[\r\n]+/g, " ") })}
              />
              <div className="survey-meta">
                <WorkspaceTour guide="studio" auto={!assistantPanel} compact />
                <div className="kind-control">
                  <Globe />
                  {t(form.language)}
                  {available.length !== 1 && <ChevronDown />}
                  <Dropdown
                    disabled={available.length === 1}
                    aria-label={t("Survey language")}
                    title={t(
                      saved ? "Survey language" : "Questions and choices will stay as written.",
                    )}
                    value={form.language}
                    onValueChange={(language) => {
                      if (language === form.language) return;
                      if (saved) {
                        const next = surveyVersion(existing, language as Form["language"]);
                        if (next) change(toForm(next));
                        return;
                      }
                      change({
                        language: language as Form["language"],
                        fields: fields.map((f) => ({ ...f, spokenOptions: undefined })),
                      });
                    }}
                    options={surveyOptions(t).filter(
                      (option) => !saved || available.includes(option.value),
                    )}
                  />
                </div>
                <button
                  type="button"
                  className="survey-translate"
                  aria-label={t("Translate survey")}
                  aria-haspopup="dialog"
                  disabled={busy || available.length === languages.length}
                  onClick={openTranslation}
                >
                  <Languages />
                  {t("Translate")}
                </button>
                {multilingual && (
                  <b className="survey-language-count">
                    {available.length} {t("Languages")}
                  </b>
                )}
                <small>
                  {fields.length} {t("/ 10 questions")}
                </small>
                {(fields.length > 1 || outline) && (
                  <ActionButton
                    className="outline-toggle"
                    aria-label={t("Compact")}
                    title={t("Compact")}
                    type="button"
                    aria-pressed={outline}
                    onClick={() => setOutline(!outline)}
                  >
                    <List />
                    <span>{t("Compact")}</span>
                  </ActionButton>
                )}
                <button
                  className="assist ai-pill"
                  type="button"
                  disabled={busy}
                  onClick={() => openAssistant("draft")}
                >
                  <DraftIcon />
                  {t("Draft with AI")}
                </button>
              </div>
              {mismatches.length > 0 && (
                <small role="status">
                  {t("Survey language")} · {t(form.language)} · {t("Review")}{" "}
                  {mismatches.map((n) => `Q${n}`).join(", ")}
                </small>
              )}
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
                {t("Add question")}
              </button>
              <button
                type="button"
                className="plain jump-fields"
                onClick={() => {
                  setTree(false);
                  toggleLeft();
                }}
              >
                {t("Choose field type")}
              </button>
              {!valid && (form.title || fields.some((f) => f.text)) && (
                <p className="validation">{t(reason)}</p>
              )}
              {existing && !saved && !rename && (
                <p>{t("Saving a copy keeps earlier responses with the original questions.")}</p>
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
            translate={(target) => {
              setAssistantPanel(false);
              const version = saved && surveyVersion(existing, target);
              if (version) return change(toForm(version));
              openTranslation();
              setTranslationTarget(target);
            }}
            apply={(proposal, target) => {
              change(proposal);
              if (target && target !== proposal.language) {
                setTranslationTarget(target);
                setDialog("translate");
                setAssistantPanel(false);
              }
              select(proposal.fields[0]?.id);
              if (narrowRight) setAssistantPanel(false);
              setOutline(false);
              setFlow(false);
            }}
          />
        )}
        {!assistantPanel && (
          <Panel
            open={showRight}
            side="right"
            label={t("Inspector")}
            narrow={narrowRight}
            width={rightWidth}
            resize={setRightWidth}
            close={() => (narrowRight ? setSheet(undefined) : setRight(false))}
          >
            <SlidingTabs className="panel-tabs" value={tab}>
              <button
                ref={testTab}
                type="button"
                aria-pressed={tab === "test"}
                onClick={() => setTab("test")}
              >
                <AudioLines />
                {t("Test")}
              </button>
              <button type="button" aria-pressed={tab === "logic"} onClick={() => setTab("logic")}>
                <GitBranch />
                {t("Logic")}
              </button>
              <button type="button" aria-pressed={tab === "tools"} onClick={() => setTab("tools")}>
                <SlidersHorizontal />
                {t("Tools")}
              </button>
            </SlidingTabs>
            <div className="panel-content" key={tab === "logic" ? current?.id : tab}>
              <WorkspaceTour guide={tab} key={tab} compact />
              {tab === "test" && (
                <Agent
                  key={agent?.binding ?? callPause ?? "practice"}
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
                          await request(`surveys/${saved}/test-responses`, {
                            id,
                            answers,
                            language: form.language,
                          });
                        }
                      : undefined
                  }
                />
              )}
              {tab === "logic" && current && (
                <>
                  <Dropdown
                    aria-label={t("Question to configure")}
                    className="logic-source"
                    value={current.id}
                    onValueChange={(selectedValue) => {
                      select(selectedValue);
                      if (!flow)
                        document
                          .getElementById(`field-${selectedValue}`)
                          ?.scrollIntoView({ block: "nearest" });
                    }}
                    options={fields.map((f) => ({
                      value: f.id,
                      label: questionName(fields, f.id, t),
                    }))}
                  />
                  {flow && (
                    <>
                      <button
                        type="button"
                        className="edit-in-flow plain"
                        onClick={() => focusQuestion(current.id)}
                      >
                        <SquarePen />
                        {t("Edit question")}
                      </button>
                      <small>
                        {t("Drag an answer dot to a later question or add a link below.")}
                      </small>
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
                    <button
                      className="ai-pill"
                      type="button"
                      disabled={busy}
                      onClick={() => openAssistant("draft")}
                    >
                      <DraftIcon />
                      {t("Draft with AI")}
                    </button>
                    <button type="button" onClick={() => setDialog("section")}>
                      <SquareStack />
                      {t("Group questions")}
                    </button>
                  </div>
                  {!callable && (
                    <p className="validation">
                      {t("Replace unsupported fields to save and test by phone.")}
                    </p>
                  )}
                  {assistant !== "Sarvam" && (
                    <p className="validation">
                      {t("For translations and speech, connect Sarvam in")}{" "}
                      <a className="return-link" href="/models">
                        {t("AI models")}
                      </a>
                      .
                    </p>
                  )}
                  {assistant === "Sarvam" && (
                    <section className="model-tools">
                      <button
                        type="button"
                        disabled={!valid || busy || available.length === languages.length}
                        onClick={openTranslation}
                      >
                        <Languages />
                        {t("Translate survey")}
                      </button>
                      {hasVoice(form.language) && fields.some((f) => !automatic(f.kind)) && (
                        <button
                          type="button"
                          disabled={!valid || busy}
                          onClick={() => setDialog("audio")}
                        >
                          <Headphones />
                          {t("Questionnaire audio")}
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
                        {t("Response insights")} ({rows.length})
                      </button>
                    </section>
                  )}
                  <section className="model-tools">
                    <label>
                      {t("Participation")}
                      <Dropdown
                        className="logic-source"
                        value={fields.some((f) => f.participation) ? "first" : "separate"}
                        disabled={busy}
                        onValueChange={(selectedValue) =>
                          change({
                            fields: fields.map((f, i) => ({
                              ...f,
                              participation:
                                i === 0 && selectedValue === "first" ? true : undefined,
                            })),
                          })
                        }
                        options={[
                          { value: "separate", label: t("Ask before the survey") },
                          {
                            value: "first",
                            disabled: !canAskParticipation(fields[0]),
                            label: t("Use Q1 for permission"),
                          },
                        ]}
                      />
                    </label>
                    <small>
                      {fields[0]?.participation ? (
                        <>
                          {t("Yes")} → {t("Start a voice survey")} · {t("No")} → {t("End survey")}.{" "}
                          {t("Permission is excluded from response counts.")}
                        </>
                      ) : (
                        t(
                          "The agent asks permission separately. If Q1 already asks for consent, use an unconditional Yes / No question and select it here.",
                        )
                      )}
                    </small>
                  </section>
                  <button type="button" onClick={() => setDialog("setup")}>
                    <Cable />
                    {t("Agent setup")}
                  </button>
                  {callable && (
                    <button
                      className="campaign-trigger"
                      type="button"
                      onClick={() => setDialog("campaigns")}
                    >
                      <CalendarClock />
                      {t("Call campaigns")}
                    </button>
                  )}
                  {canDial && saved && (
                    <button type="button" disabled={busy} onClick={() => setDialog("direct")}>
                      <Phone />
                      {t("Direct call")}
                    </button>
                  )}
                  {canDial && !saved && (
                    <p className="validation">{t("Save your survey to schedule calls.")}</p>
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
        <AgentSetup
          live={live}
          callPause={callPause}
          turnTools={agent?.turnTools}
          form={valid}
          close={() => setDialog(undefined)}
        />
      )}
      {dialog === "direct" && canDial && saved && existing && (
        <DirectCall
          key={agent?.binding}
          canTranslate={assistant === "Sarvam"}
          onSurvey={onSurvey}
          survey={existing}
          initialLanguage={form.language}
          request={request}
          agent={agent}
          onUpdate={onUpdate}
          close={() => setDialog(undefined)}
        />
      )}
      {dialog === "campaigns" &&
        (callable && campaignLanguage && saved ? (
          <Campaigns
            key={agent?.binding ?? "preview"}
            id={saved}
            live={live}
            callPause={callPause}
            canTranslate={assistant === "Sarvam"}
            onSurvey={onSurvey}
            onUpdate={onUpdate}
            practice={() => {
              setDialog(undefined);
              openRight("test");
            }}
            setup={() => setDialog("setup")}
            title={form.title}
            language={campaignLanguage}
            survey={existing}
            request={request}
            close={() => setDialog(undefined)}
          />
        ) : (
          <Dialog guide="prepare" title={t("Call campaigns")} close={() => setDialog(undefined)}>
            <p>
              {t(
                "Schedule a saved survey for a list of people who agreed to receive a call. Sarvam places calls within your chosen time window.",
              )}
            </p>
            {!live && (
              <>
                <CallPreviewNotice callPause={callPause} />
                <button
                  type="button"
                  onClick={() => {
                    setDialog(undefined);
                    openRight("test");
                  }}
                >
                  {t("Try the agent")}
                </button>
                {!callPause && (
                  <button type="button" onClick={() => setDialog("setup")}>
                    {t("Agent and number setup")}
                  </button>
                )}
              </>
            )}
            {!campaignLanguage && (
              <p>{t("Translate the survey to a supported language before calling.")}</p>
            )}
            {!saved && <p>{t("Save your survey before scheduling.")}</p>}
            <div className="dialog-actions">
              <button type="button" onClick={() => setDialog(undefined)}>
                {t("Close")}
              </button>
            </div>
          </Dialog>
        ))}
      {dialog === "translate" && (
        <Translation
          initialTarget={translationTarget}
          save={saveTranslations}
          saveLabel={saved ? "Add languages" : saveLabel}
          stored={saved || rename ? existing?.translations : undefined}
          enabled={assistant === "Sarvam"}
          form={
            saved || (rename && rename.language !== initial.language) ? initial : (valid ?? form)
          }
          close={() => setDialog(undefined)}
        />
      )}
      {dialog === "audio" && valid && (
        <AudioPreview form={valid} close={() => setDialog(undefined)} />
      )}
      {dialog === "insights" && valid && (
        <Dialog
          guide="insights"
          title={t("Recent response insights")}
          close={() => setDialog(undefined)}
        >
          <Insights form={valid} rows={rows} selection={analysis?.report} />
        </Dialog>
      )}
    </StudioFrame>
  );
}
