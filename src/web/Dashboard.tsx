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

import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  AudioLines,
  CalendarClock,
  ChevronDown,
  Files,
  FileText,
  Languages,
  MessageSquareText,
  PhoneCall,
  PhoneOutgoing,
  Plus,
  RefreshCw,
  Search,
  SquarePen,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useContext, useLayoutEffect, useRef, useState } from "react";
import { toForm } from "../builder";
import { nativeName } from "../language";
import {
  type Call,
  hasCalling,
  type Language,
  type Survey,
  surveyLanguages,
  surveyVersion,
  type Workspace,
} from "../shared";
import { ActionButton } from "./ActionTip";
import { Dialog } from "./builder/Dialog";
import { callStatus } from "./CallDetailsPage";
import { CallLoader } from "./CallLoader";
import {
  CallAgain,
  CallPreviewNotice,
  type CallRequest,
  DirectCall,
  hasResponse,
} from "./DirectCall";
import { DispatchPanel } from "./DispatchPanel";
import { Dropdown } from "./Dropdown";
import { surveyOptions, useInterfaceLocale, useTranslation } from "./Language";
import { navigate } from "./navigation";
import { Records, SurveyFilter } from "./Records";
import { ScheduledCalls } from "./ScheduledCalls";
import { SetAssistantView, StartSurvey, Toolbar } from "./Sidebar";
import { preloadStudio } from "./StudioLoader";
import { SurveyCallStats } from "./SurveyCallStats";
import { SurveyTrash } from "./SurveyTrash";

const ScheduleCalls = lazy(() => import("./builder/ScheduleCalls"));

function SurveyStarter({ first }: { first: boolean }) {
  const t = useTranslation();

  const start = useContext(StartSurvey);
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [language, setLanguage] = useState<Language>("English");
  return (
    <section className="survey-starter">
      <h2>{first ? t("Create your first survey") : t("Start a voice survey")}</h2>
      <form
        onFocus={preloadStudio}
        onSubmit={(event) => {
          event.preventDefault();
          start?.(toForm({ title: title.trim(), language, questions: [question.trim()] }));
        }}
      >
        <label>
          {t("Survey name")}
          <input
            type="text"
            placeholder={t("Customer feedback")}
            maxLength={100}
            dir="auto"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label>
          {t("Language")}
          <span className="starter-language">
            <Languages aria-hidden="true" />
            <Dropdown
              aria-label={t("Survey language")}
              value={language}
              onValueChange={(selectedValue) => setLanguage(selectedValue as Language)}
              options={surveyOptions(t)}
            />
            <ChevronDown aria-hidden="true" />
          </span>
        </label>
        <label className="starter-question">
          {t("First question")}
          <textarea
            rows={1}
            aria-label={t("First survey question")}
            placeholder={t("How was your visit?")}
            maxLength={400}
            dir="auto"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
        </label>
        <div className="starter-actions">
          <p>
            {hasCalling(language)
              ? t("Add more questions and test your survey in the builder.")
              : t("This language supports transcription but not phone calls.")}
          </p>
          <button className="cta" type="submit" disabled={!start} onPointerEnter={preloadStudio}>
            {t("Open builder")}
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}

const surveyColumns = ["Survey", "Language", "Questions", "Recent responses"] as const;
type SurveySort = { column: (typeof surveyColumns)[number]; direction: "ascending" | "descending" };
const sortOptions = surveyColumns.flatMap((column): SurveySort[] => [
  { column, direction: "ascending" },
  { column, direction: "descending" },
]);

function SurveyOrder({ sort, change }: { sort?: SurveySort; change: (next?: SurveySort) => void }) {
  const t = useTranslation();
  const value = sortOptions.findIndex(
    (option) => option.column === sort?.column && option.direction === sort.direction,
  );
  return (
    <label className="survey-order">
      <ArrowUpDown aria-hidden="true" />
      <Dropdown
        aria-label={t("Sort surveys")}
        value={value}
        onValueChange={(selectedValue) => change(sortOptions[Number(selectedValue)])}
        options={[
          { value: -1, label: `${t("Date")} ↓` },
          ...sortOptions.map(({ column, direction }, value) => ({
            value,
            label: `${t(column)} ${direction === "ascending" ? "↑" : "↓"}`,
          })),
        ]}
      />
    </label>
  );
}

export function Dashboard({
  workspace,
  page,
  busy,
  refresh,
  request,
  onUpdate,
  onSurvey,
  onTrashChange = refresh,
  historyFilter,
}: {
  workspace: Workspace;
  page: string;
  busy: boolean;
  refresh: () => void;
  request: CallRequest;
  onUpdate: (call: Call) => void;
  onSurvey?: (survey: Survey) => void;
  historyFilter?: [string, (id: string) => void];
  onTrashChange?: () => void | Promise<void>;
}) {
  const t = useTranslation();

  const uiLocale = useInterfaceLocale();
  const overview = page === "/dashboard";
  const { surveys, calls, deletedSurveys = [] } = workspace;
  const [removing, setRemoving] = useState<string>();
  const showStarter = overview || (page === "/surveys" && !surveys.length);
  const [sort, setSort] = useState<SurveySort>();
  const [search, setSearch] = useState("");
  const setView = useContext(SetAssistantView);
  const searchInput = useRef<HTMLInputElement>(null);
  const localFilter = useState("");
  const [callFilter, setCallFilter] = historyFilter ?? localFilter;
  const historySurveys = surveys.concat(deletedSurveys);
  const byId = new Map(historySurveys.map((s) => [s.id, s]));
  const callSurvey =
    page === "/calls" && historySurveys.length > 1 && byId.has(callFilter) ? callFilter : "";
  useLayoutEffect(() => {
    if (callSurvey) setView?.({ page: "Call history", surveyId: callSurvey });
    else if (search.trim())
      setView?.({ page: overview ? "Dashboard" : "Surveys", search: search.trim().slice(0, 100) });
    else return;
    return () => setView?.();
  }, [setView, overview, search, callSurvey]);
  const visibleCalls = overview
    ? calls.slice(0, 5)
    : callSurvey
      ? calls.filter((call) => call.surveyId === callSurvey)
      : calls;
  const [calling, setCalling] = useState<string>();
  const [scheduling, setScheduling] = useState(false);
  const query = search.trim().toLowerCase();
  const filtered = surveys.filter((s) =>
    [
      s.title,
      ...(s.translations ?? []).map((item) => item.title),
      ...surveyLanguages(s).flatMap((language) => [language, nativeName(language), t(language)]),
    ].some((text) => text.toLowerCase().includes(query)),
  );
  const responseCounts = new Map<string, number>();
  const reviews = new Map<string, number>();
  let reviewTotal = 0;
  let responses = 0;
  for (const call of calls) {
    if (
      call.status === "connected" &&
      call.quality === "review" &&
      call.userSpeech !== false &&
      call.capturedCount
    ) {
      reviewTotal++;
      reviews.set(call.surveyId, (reviews.get(call.surveyId) ?? 0) + 1);
    } else if (!hasResponse(call, byId.get(call.surveyId))) continue;
    responses++;
    responseCounts.set(call.surveyId, (responseCounts.get(call.surveyId) ?? 0) + 1);
  }
  // Filtering creates a new array, preserving the workspace's original recency order.
  if (sort) {
    const collator = new Intl.Collator(uiLocale, { numeric: true, sensitivity: "base" });
    filtered.sort((a, b) => {
      const direction = sort.direction === "ascending" ? 1 : -1;
      switch (sort.column) {
        case "Survey":
          return direction * collator.compare(a.title, b.title);
        case "Language":
          return direction * collator.compare(t(a.language), t(b.language));
        case "Questions":
          return direction * (a.questions.length - b.questions.length);
        default:
          return direction * ((responseCounts.get(a.id) ?? 0) - (responseCounts.get(b.id) ?? 0));
      }
    });
  }
  const selected = workspace.live && calling && surveys.find((s) => s.id === calling);
  const create = (
    <a
      href="/studio"
      className={showStarter ? "blank-survey" : "cta"}
      onPointerEnter={preloadStudio}
      onFocus={preloadStudio}
    >
      <Plus />
      {showStarter ? t("Blank survey") : t("New survey")}
    </a>
  );
  return (
    <main className="workspace dashboard" data-overview={overview}>
      <Toolbar>
        {page === "/calls" && surveys.length > 0 ? (
          <button
            type="button"
            className="cta"
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => setScheduling(true)}
          >
            <CalendarClock aria-hidden="true" />
            {t("Schedule calls")}
          </button>
        ) : (
          create
        )}
      </Toolbar>
      {scheduling && surveys.length > 0 && (
        <Suspense
          fallback={
            <Dialog title={t("Schedule calls")} close={() => setScheduling(false)}>
              <CallLoader />
            </Dialog>
          }
        >
          <ScheduleCalls
            key={workspace.liveAgent?.binding ?? "preview"}
            surveys={surveys}
            initial={surveys.some((s) => s.id === callSurvey) ? callSurvey : ""}
            live={workspace.live}
            callPause={workspace.callPause}
            canTranslate={workspace.assistant === "Sarvam"}
            onSurvey={onSurvey}
            onUpdate={onUpdate}
            request={request}
            close={() => setScheduling(false)}
          />
        </Suspense>
      )}
      {showStarter && (
        <div className="dashboard-top">
          <SurveyStarter first={!historySurveys.length} />
          {!surveys.length && !workspace.live && !workspace.callPause && (
            <div className="starter-voice">
              <a href="/voice" className="return-link">
                <AudioLines aria-hidden="true" />
                {t("Connect Sarvam Voice Agents")}
                <ArrowRight aria-hidden="true" />
              </a>
              <a href="/docs/voice" target="_blank" rel="noreferrer" className="return-link">
                {t("Setup guide")} ↗
              </a>
            </div>
          )}
          {surveys.length > 0 && (
            <section id="survey-overview" aria-label={t("Survey overview")}>
              <div className="row">
                <h2>{t("Overview")}</h2>
                <button
                  type="button"
                  className="icon"
                  onClick={refresh}
                  disabled={busy}
                  aria-label={busy ? t("Refreshing overview") : t("Refresh overview")}
                  title={t("Refresh overview")}
                >
                  <RefreshCw />
                </button>
              </div>
              <div className="stats">
                <a href="/surveys">
                  <Files aria-hidden="true" />
                  {t("Saved surveys")}
                  <strong>{surveys.length}</strong>
                </a>
                <div>
                  <Languages aria-hidden="true" />
                  {t("Languages")}
                  <strong>{new Set(surveys.flatMap(surveyLanguages)).size}</strong>
                </div>
                <a href="/responses">
                  <MessageSquareText aria-hidden="true" />
                  {reviewTotal ? (
                    <div>
                      {t("Recent responses")}
                      <small className="review-total">
                        {t("Needs review")} · {reviewTotal}
                      </small>
                    </div>
                  ) : (
                    t("Recent responses")
                  )}
                  <strong>{responses}</strong>
                </a>
              </div>
            </section>
          )}
        </div>
      )}
      {(overview || page === "/surveys") && surveys.length > 0 && (
        <section className="history survey-history">
          <div className="row">
            <h2 id="survey-list-title">
              {overview ? t("Recent surveys") : t("All surveys")}
              {!overview && <span className="survey-total">{filtered.length}</span>}
            </h2>
            {!overview && <SurveyOrder sort={sort} change={setSort} />}
            <div className="search">
              <Search aria-hidden="true" />
              <input
                ref={searchInput}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={overview ? t("Search surveys") : t("Search by name or language")}
                title={t("Search by name or language")}
                aria-label={t("Search surveys")}
              />
            </div>
          </div>
          <div className="survey-list">
            <table aria-labelledby="survey-list-title">
              <thead>
                <tr>
                  {surveyColumns.map((column) => {
                    const direction = sort?.column === column ? sort.direction : undefined;
                    const Icon =
                      direction === "ascending" ? ArrowUp : direction ? ArrowDown : ArrowUpDown;
                    return (
                      <th
                        key={column}
                        scope="col"
                        aria-sort={direction}
                        className={
                          column === "Survey" || column === "Language" ? undefined : "numeric"
                        }
                      >
                        {overview ? (
                          t(column)
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setSort(
                                direction === "descending"
                                  ? undefined
                                  : { column, direction: direction ? "descending" : "ascending" },
                              )
                            }
                          >
                            {t(column)}
                            <Icon aria-hidden="true" />
                          </button>
                        )}
                      </th>
                    );
                  })}
                  <th scope="col" aria-label={t("Actions")} />
                </tr>
              </thead>
              <tbody>
                {(overview && !query ? filtered.slice(0, 5) : filtered).map((s) => {
                  const questions = `${s.questions.length} ${t(s.questions.length === 1 ? "question" : "questions")}`;
                  const count = responseCounts.get(s.id) ?? 0;
                  const versions = surveyLanguages(s).map(t);
                  const label =
                    versions.length > 1
                      ? `${t(s.language)} +${versions.length - 1}`
                      : t(s.language);
                  return (
                    <tr key={s.id} onPointerEnter={preloadStudio}>
                      <th scope="row">
                        <a
                          href={`/studio/${s.id}`}
                          onFocus={preloadStudio}
                          aria-label={`${s.title}, ${versions.join(", ")}, ${questions}`}
                          aria-describedby={`responses-${s.id}`}
                        >
                          <FileText aria-hidden="true" />
                          <div>
                            <bdi>{s.title}</bdi>
                            <small>
                              {label} · {questions.replace(" ", "\u00a0")}
                              {sort?.column === "Recent responses" &&
                                ` · ${count} ${t("recent")} ${t(count === 1 ? "response" : "responses")}`}
                            </small>
                          </div>
                        </a>
                      </th>
                      <td title={versions.join(", ")}>{label}</td>
                      <td className="numeric">{s.questions.length}</td>
                      <td className="numeric" id={`responses-${s.id}`}>
                        {count}
                        {reviews.has(s.id) && (
                          <small className="review-total">
                            {t("Needs review")} · {reviews.get(s.id)}
                          </small>
                        )}
                        <span>
                          {" "}
                          {t("recent")} {count === 1 ? t("response") : t("responses")}
                        </span>
                      </td>
                      <td className="survey-action">
                        <button
                          type="button"
                          aria-label={`${t("Edit")} ${s.title}`}
                          title={t("Edit")}
                          disabled={busy}
                          onFocus={preloadStudio}
                          onClick={() => {
                            navigate(`/studio/${s.id}`);
                          }}
                        >
                          <SquarePen aria-hidden="true" />
                          <span>{t("Edit")}</span>
                        </button>
                        {workspace.live && (
                          <button
                            type="button"
                            aria-label={`${t("Call with")} ${s.title} ${t("in")} ${t(s.language)}`}
                            aria-haspopup="dialog"
                            disabled={busy}
                            onClick={() => setCalling(s.id)}
                          >
                            <PhoneOutgoing aria-hidden="true" />
                            <span>{t("Call")}</span>
                          </button>
                        )}
                        <ActionButton
                          className="icon survey-delete"
                          aria-label={`${t("Delete survey")} ${s.title}`}
                          title={t("Delete survey")}
                          aria-haspopup="dialog"
                          disabled={busy}
                          onClick={() => setRemoving(s.id)}
                        >
                          <Trash2 aria-hidden="true" />
                        </ActionButton>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <div className="no-matches">
                        <p>{t("No surveys match your search.")}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearch("");
                            searchInput.current?.focus();
                          }}
                        >
                          {t("Clear search")}
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {overview && surveys.length > 5 && !query && (
            <a className="view-all" href="/surveys">
              {t("View all surveys")}
            </a>
          )}
        </section>
      )}
      {page !== "/calls" && (
        <SurveyTrash
          surveys={deletedSurveys}
          showList={page === "/trash"}
          removing={surveys.find((s) => s.id === removing)}
          close={() => setRemoving(undefined)}
          request={request}
          onChange={onTrashChange}
          busy={busy}
        />
      )}
      {page === "/calls" && workspace.liveAgent && (
        <DispatchPanel agent={workspace.liveAgent} request={request} />
      )}
      {page === "/calls" && !workspace.live && (
        <CallPreviewNotice callPause={workspace.callPause} />
      )}
      {page === "/calls" && (
        <ScheduledCalls
          request={request}
          surveys={byId}
          live={workspace.live}
          scheduling={scheduling}
        />
      )}
      {(page === "/calls" || (overview && calls.length > 0)) && (
        <section className="history">
          <div className="row">
            <h2>{overview ? t("Recent calls") : t("Latest 100 calls")}</h2>
            <div className="call-filters">
              {!overview && historySurveys.length > 1 && (
                <SurveyFilter
                  surveys={historySurveys}
                  value={callSurvey}
                  onChange={setCallFilter}
                />
              )}
              <button type="button" onClick={refresh} disabled={busy}>
                <RefreshCw />
                {busy ? t("Refreshing…") : t("Refresh")}
              </button>
            </div>
          </div>
          {!overview && visibleCalls.length > 0 && (
            <SurveyCallStats calls={visibleCalls} surveys={byId} reviews={reviews} />
          )}
          {visibleCalls.length === 0 ? (
            <div className="first-survey">
              <PhoneCall aria-hidden="true" />
              <h2>{t("No calls yet")}</h2>
              {callSurvey ? (
                <button type="button" onClick={() => setCallFilter("")}>
                  {t("All surveys")}
                </button>
              ) : (
                <a href="/surveys" className="cta">
                  {t("View surveys")}
                </a>
              )}
            </div>
          ) : (
            <Records calls>
              {visibleCalls.map((call) => {
                const survey = surveyVersion(byId.get(call.surveyId), call.surveyLanguage);
                const attempt = call.attempts?.findIndex((a) => a.id === call.id) ?? -1;
                const at = call.attempts?.[attempt]?.at ?? call.createdAt;
                const entry = (
                  <a key={call.id} className="call-entry" href={`/calls/${call.id}`}>
                    <div>
                      <b dir="auto">{survey?.title ?? t("Survey")}</b>
                      <small>
                        {t(call.spokenLanguage ?? survey?.language ?? "")} ·{" "}
                        {call.campaignId
                          ? t("Campaign")
                          : call.mode === "phone"
                            ? t("Phone")
                            : t("Practice")}
                        {attempt >= 0 &&
                          call.attempts &&
                          (call.attempts.length > 1 || call.status !== "connected") &&
                          (call.attempts.length === 1
                            ? " · 1 attempt"
                            : ` · Attempt ${attempt + 1} of ${call.attempts.length}`)}
                      </small>
                      {call.retryAt && call.attempts?.at(-1)?.id === call.id && (
                        <small>
                          Next retry ·{" "}
                          {new Date(call.retryAt).toLocaleString(uiLocale, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </small>
                      )}
                    </div>
                    <span data-connected={call.status === "connected"}>
                      {t(call.status.replaceAll("_", " "))}
                      {call.quality === "review" && (
                        <small className="review-total">{t("Needs review")}</small>
                      )}
                      {call.confirmedAt && <small>{t(callStatus(call))}</small>}
                    </span>
                    <time dateTime={at}>
                      {new Date(at).toLocaleString(uiLocale, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </time>
                  </a>
                );
                return call.canRetry &&
                  workspace.live &&
                  workspace.liveAgent &&
                  survey &&
                  !survey.deletedAt ? (
                  <div key={call.id} className="retry-row">
                    {entry}
                    <CallAgain
                      call={call}
                      agent={workspace.liveAgent}
                      survey={survey}
                      request={request}
                      refresh={refresh}
                    />
                  </div>
                ) : (
                  entry
                );
              })}
            </Records>
          )}
          {overview && calls.length > 5 && (
            <a className="view-all" href="/calls">
              {t("View call history")}
            </a>
          )}
        </section>
      )}
      {selected && (
        <DirectCall
          key={`${selected.id}:${workspace.liveAgent?.binding}`}
          canTranslate={workspace.assistant === "Sarvam"}
          onSurvey={onSurvey}
          survey={selected}
          agent={workspace.liveAgent}
          request={request}
          onUpdate={onUpdate}
          close={() => setCalling(undefined)}
        />
      )}
    </main>
  );
}
