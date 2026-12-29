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
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  RefreshCw,
  X,
} from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useState } from "react";
import { type Call, type ResponseFilter, type Survey, surveyVersion } from "../shared";
import { callHref } from "./CallDetailsPage";
import { CallLoader } from "./CallLoader";
import { useInterfaceLocale, useTranslation } from "./Language";
import { AnswerList, Records, SurveyFilter, surveyAnswers } from "./Records";
import { SetAssistantView, Toolbar } from "./Sidebar";

type RecordRow = Pick<
  Call,
  | "id"
  | "surveyId"
  | "mode"
  | "campaignId"
  | "createdAt"
  | "quality"
  | "spokenLanguage"
  | "surveyLanguage"
  | "capturedCount"
  | "confirmedAt"
  | "mediaAvailable"
  | "mediaError"
  | "mediaComplete"
  | "mediaSaved"
  | "durationSeconds"
  | "agentVersion"
> & {
  status?: string;
  answers: Call["answers"];
  finishedAt: string | null;
  campaignName: string | null;
};
type Campaign = { id: string; name: string; surveyId: string };
type Page = { total: number; size: number; items: RecordRow[]; campaign?: Campaign };

const campaignPrefix = "/responses/campaign/";
export const campaignResponsesHref = (id: string) => campaignPrefix + id;

export function responseRoute(path: string) {
  const detail =
    /^\/responses\/(call|tests)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(
      path,
    );
  if (detail?.[2])
    return detail[1] === "tests"
      ? { tests: true, testRunId: detail[2] }
      : { tests: false, callId: detail[2] };
  if (path === "/responses" || path === "/responses/tests")
    return { tests: path === "/responses/tests" };
  if (path.startsWith(campaignPrefix))
    return { tests: false, campaignId: path.slice(campaignPrefix.length) };
}

export function EmptyResponses({
  survey,
  tests,
  campaign,
}: {
  survey?: Survey;
  tests: boolean;
  campaign: boolean;
}) {
  const t = useTranslation();

  return (
    <div className="first-survey">
      <MessageSquareText />
      <h2>
        {tests
          ? t("No saved test runs")
          : campaign
            ? t("No campaign responses yet")
            : t("No responses yet")}
      </h2>
      <p>
        {tests
          ? t("Finish an agent demo on a saved survey and select Save test response.")
          : campaign
            ? `${t("Answers to")} ${survey?.title ?? t("this survey")} ${t("from this campaign will appear here.")}`
            : t("Answers from connected calls and campaigns will appear here.")}
      </p>
      <a className="cta" href={survey && !survey.deletedAt ? `/studio/${survey.id}` : "/surveys"}>
        {survey && !survey.deletedAt ? t("Open survey") : t("View surveys")}
      </a>
    </div>
  );
}

export function ResponseRow({
  survey,
  item,
  filtered,
}: {
  survey: Survey;
  item: RecordRow;
  filtered?: boolean;
}) {
  const t = useTranslation();

  const uiLocale = useInterfaceLocale();
  const date = item.createdAt;
  const review = item.quality === "review";
  const questions = surveyAnswers(survey, item.answers ?? []);
  const count = questions.filter((q) => !q.derived && q.value?.trim()).length;
  const summary = (
    <>
      <div>
        <b dir="auto">{survey.title}</b>
        <small>
          {t(item.spokenLanguage ?? survey.language)} ·{" "}
          {item.mode === "practice"
            ? t("Test run")
            : item.campaignId
              ? t("Campaign")
              : t("Direct call")}
          {item.durationSeconds != null &&
            ` · ${Math.floor(item.durationSeconds / 60)}:${String(item.durationSeconds % 60).padStart(2, "0")}`}
          {item.mediaAvailable && " · Recording & transcript"}
          {item.mode === "phone" && item.campaignId && item.campaignName && (
            <>
              {" "}
              ·{" "}
              {filtered ? (
                item.campaignName
              ) : (
                <a href={campaignResponsesHref(item.campaignId)}>{item.campaignName}</a>
              )}
            </>
          )}
        </small>
      </div>
      <span className="response-count" data-partial={review || item.quality === "partial"}>
        {!count && !review && item.status ? (
          t(item.status.replaceAll("_", " "))
        ) : review ? (
          <>
            <em className="call-tag" data-review="true">
              {t("Needs review")}
            </em>
            {!!item.capturedCount && (
              <small>
                {item.capturedCount} {t(item.capturedCount === 1 ? "answer" : "answers")}
              </small>
            )}
          </>
        ) : (
          <>
            {item.confirmedAt && (
              <em className="call-tag" data-confirmed="true">
                Confirmed
              </em>
            )}
            {item.quality === "partial" ? t("Partial · ") : ""}
            {count} {count === 1 ? t("answer") : t("answers")}
          </>
        )}
      </span>
      <time dateTime={date}>
        {new Date(date).toLocaleString(uiLocale, { dateStyle: "medium", timeStyle: "short" })}
      </time>
    </>
  );
  if (item.mode === "phone") {
    return (
      <div className="phone-response">
        {summary}
        <a
          className="call-open"
          href={callHref(item.id)}
          aria-label={`Open call · ${survey.title} · ${new Date(date).toLocaleString(uiLocale)}`}
        >
          Open call
        </a>
      </div>
    );
  }
  return (
    <a className="response-row" href={`/responses/tests/${item.id}`}>
      {summary}
    </a>
  );
}

export function TestRunDetails({ item, survey }: { item: RecordRow; survey: Survey }) {
  const t = useTranslation();
  const locale = useInterfaceLocale();
  return (
    <article className="response-detail">
      <header className="row">
        <h2 dir="auto">{survey.title}</h2>
        {!survey.deletedAt && (
          <a className="return-link" href={`/studio/${survey.id}`}>
            {t("Open survey")}
          </a>
        )}
      </header>
      <p>
        {t("Test run")} · {t(survey.language)} ·{" "}
        <time dateTime={item.createdAt}>
          {new Date(item.createdAt).toLocaleString(locale, {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </time>
      </p>
      <AnswerList questions={surveyAnswers(survey, item.answers ?? [])} />
    </article>
  );
}

export function ResponsesPage({
  surveys,
  tests,
  testRunId,
  campaignId,
  request,
}: {
  surveys: Survey[];
  tests: boolean;
  testRunId?: string;
  campaignId?: string;
  request: <T>(path: string, body?: unknown, signal?: AbortSignal) => Promise<T>;
}) {
  const t = useTranslation();

  const [filter, setFilter] = useState<ResponseFilter | "">("");
  const [query, load] = useState({ page: 1, survey: "" });
  const { survey, page } = query;
  const go = (page: number) => load({ survey, page });
  const [result, setResult] = useState<{ id?: string; data: Page }>();
  const data = result?.id === testRunId ? result?.data : undefined;
  const [error, setError] = useState("");
  const byId = new Map(surveys.map((s) => [s.id, s]));
  const filtered = campaignId !== undefined;
  const selected = byId.get(data?.campaign?.surveyId ?? survey);
  const setView = useContext(SetAssistantView);
  useLayoutEffect(() => {
    if (testRunId) return;
    setView?.({
      page: "Responses",
      surveyId: survey || undefined,
      campaignId,
      mode: tests ? "practice" : "phone",
      pageNumber: page,
      filter: tests || !filter ? undefined : filter,
    });
    return () => setView?.();
  }, [setView, survey, campaignId, tests, page, filter, testRunId]);
  useEffect(() => {
    const { survey, page } = query;
    const abort = new AbortController();
    const params = new URLSearchParams({
      mode: tests ? "practice" : "phone",
      page: testRunId ? "1" : String(page),
    });
    if (filter && !tests) params.set("filter", filter);
    if (!tests) params.set("allCalls", "1");
    if (testRunId) params.set("testRun", testRunId);
    else if (campaignId !== undefined) params.set("campaign", campaignId);
    else if (survey) params.set("survey", survey);
    setError("");
    setResult(undefined);
    request<Page>(`responses?${params}`, undefined, abort.signal)
      .then((result) => {
        if (abort.signal.aborted) return;
        if (campaignId !== undefined && result.campaign?.id !== campaignId.toLowerCase()) {
          setError("Campaign not found.");
          return;
        }
        setResult({ id: testRunId, data: result });
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [query, tests, campaignId, request, filter, testRunId]);
  if (testRunId) {
    const item = data?.items.find(
      (item) => item.id === testRunId.toLowerCase() && item.mode === "practice",
    );
    const version = item && surveyVersion(byId.get(item.surveyId), item.surveyLanguage);
    return (
      <main className="workspace responses">
        <a className="test-back return-link" href="/responses/tests">
          <ArrowLeft size={16} />
          {t("Test runs")}
        </a>
        {error ? (
          <div role="alert">
            {t(error)}{" "}
            <button type="button" onClick={() => load({ ...query })}>
              {t("Try again")}
            </button>
          </div>
        ) : !data ? (
          <CallLoader label={t("Loading responses…")} />
        ) : item && version ? (
          <TestRunDetails item={item} survey={version} />
        ) : (
          <p role="alert">{t("Call not found.")}</p>
        )}
      </main>
    );
  }
  return (
    <main className="workspace responses">
      <Toolbar>
        <button type="button" disabled={!data && !error} onClick={() => load({ ...query })}>
          <RefreshCw />
          {t("Refresh")}
        </button>
      </Toolbar>
      <div className="response-filters">
        <nav aria-label={t("Response source")}>
          <a href="/responses" aria-current={!tests ? "page" : undefined}>
            {t("Calls")}
          </a>
          <a href="/responses/tests" aria-current={tests ? "page" : undefined}>
            {t("Test runs")}
          </a>
        </nav>
        {!tests && (
          <select
            className="call-filter"
            aria-label="Response status"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as ResponseFilter | "");
              go(1);
            }}
          >
            <option value="">All calls</option>
            <option value="review">{t("Needs review")}</option>
            <option value="confirmed">Confirmed</option>
            <option value="validated">Auto-validated</option>
            <option value="unanswered">{t("No answers")}</option>
          </select>
        )}
        {filtered ? (
          <a className="clear-campaign" href="/responses">
            <X size={14} aria-hidden="true" /> {t("Clear campaign filter")}
          </a>
        ) : surveys.length > 0 ? (
          <SurveyFilter
            surveys={surveys}
            value={survey}
            onChange={(survey) => load({ survey, page: 1 })}
          />
        ) : null}
      </div>
      {data?.campaign && (
        <div className="response-campaign">
          <small>
            {t("Campaign")}
            {selected && ` · ${selected.title} · ${t(selected.language)}`}
          </small>
          <h2>{data.campaign.name}</h2>
        </div>
      )}
      {error ? (
        <p role="alert">{t(error)}</p>
      ) : !data ? (
        <div className="workspace-loading" role="status">
          {t("Loading responses…")}
        </div>
      ) : data.items.length ? (
        <>
          <section aria-label={t("Saved answers")} className="response-list">
            <Records>
              {data.items.map((item) => {
                const s = surveyVersion(byId.get(item.surveyId), item.surveyLanguage);
                return s ? (
                  <ResponseRow key={item.id} item={item} survey={s} filtered={filtered} />
                ) : null;
              })}
            </Records>
          </section>
          <div className="response-pages">
            <small>
              {(page - 1) * data.size + 1}–{(page - 1) * data.size + data.items.length} {t("of")}{" "}
              {data.total}
            </small>
            {data.total > data.size && (
              <>
                <button
                  type="button"
                  aria-label={t("Previous page")}
                  disabled={page === 1}
                  onClick={() => go(page - 1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  aria-label={t("Next page")}
                  disabled={page * data.size >= data.total}
                  onClick={() => go(page + 1)}
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
        </>
      ) : filter ? (
        <p role="status">No calls match this status.</p>
      ) : (
        <EmptyResponses survey={selected} tests={tests} campaign={filtered} />
      )}
    </main>
  );
}
