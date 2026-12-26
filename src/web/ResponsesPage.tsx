import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  RefreshCw,
  X,
} from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useState } from "react";
import type { Call, Survey } from "../shared";
import { SetAssistantView, Toolbar } from "./Sidebar";

type RecordRow = Pick<
  Call,
  "id" | "surveyId" | "mode" | "campaignId" | "createdAt" | "quality" | "spokenLanguage"
> & {
  answers: (string | null)[];
  finishedAt: string | null;
  campaignName: string | null;
};
type Campaign = { id: string; name: string; surveyId: string };
type Page = { total: number; size: number; items: RecordRow[]; campaign?: Campaign };

const campaignPrefix = "#responses/campaign/";
export const campaignResponsesHref = (id: string) => campaignPrefix + id;

export function responseRoute(hash: string) {
  if (hash === "#responses" || hash === "#responses/tests")
    return { tests: hash === "#responses/tests" };
  if (hash.startsWith(campaignPrefix))
    return { tests: false, campaignId: hash.slice(campaignPrefix.length) };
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
  return (
    <div className="first-survey">
      <MessageSquareText />
      <h2>
        {tests ? "No saved test runs" : campaign ? "No campaign responses yet" : "No responses yet"}
      </h2>
      <p>
        {tests
          ? "Finish an agent demo on a saved survey and select Save test response."
          : campaign
            ? `Answers to ${survey?.title ?? "this survey"} from this campaign will appear here.`
            : "Answers from connected calls and campaigns will appear here."}
      </p>
      <a className="view-all" href={survey ? `#studio/${survey.id}` : "#surveys"}>
        {survey ? "Open survey" : "View surveys"}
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
  const date = item.finishedAt ?? item.createdAt;
  const questions = survey.questions.flatMap((text, i) => {
    const kind = survey.fields?.[i]?.kind;
    if (survey.fields?.[i]?.participation || kind === "hidden" || kind === "note") return [];
    return [{ text, number: i + 1, value: item.answers[i], derived: kind === "calculate" }];
  });
  const count = questions.filter((q) => !q.derived && q.value).length;
  return (
    <details className="response-row">
      <summary>
        <ChevronDown />
        <div>
          <b>{survey.title}</b>
          <small>
            {item.spokenLanguage ?? survey.language} ·{" "}
            {item.mode === "practice" ? "Test run" : item.campaignId ? "Campaign" : "Direct call"}
            {item.campaignId && item.campaignName && ` · ${item.campaignName}`}
          </small>
        </div>
        <span>
          {item.quality === "partial" ? "Partial · " : ""}
          {count} {count === 1 ? "answer" : "answers"}
        </span>
        <time dateTime={date}>
          {new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
        </time>
      </summary>
      <div className="response-detail">
        <dl>
          {questions.map(({ text, number, value, derived }) => (
            <div key={number}>
              <dt>
                Q{number} · {text}
                {derived ? " (calculated)" : ""}
              </dt>
              <dd>{value || <small>No answer recorded</small>}</dd>
            </div>
          ))}
        </dl>
        <div className="response-actions">
          <a className="view-all" href={`#studio/${survey.id}`}>
            Open survey
          </a>
          {item.campaignId && !filtered && (
            <a className="view-all" href={campaignResponsesHref(item.campaignId)}>
              View campaign responses
            </a>
          )}
        </div>
      </div>
    </details>
  );
}
export function ResponsesPage({
  surveys,
  tests,
  campaignId,
  request,
}: {
  surveys: Survey[];
  tests: boolean;
  campaignId?: string;
  request: <T>(path: string, body?: unknown, signal?: AbortSignal) => Promise<T>;
}) {
  const [query, load] = useState({ page: 1, survey: "" });
  const { survey, page } = query;
  const go = (page: number) => load({ survey, page });
  const [data, setData] = useState<Page>();
  const [error, setError] = useState("");
  const byId = new Map(surveys.map((s) => [s.id, s]));
  const filtered = campaignId !== undefined;
  const selected = byId.get(data?.campaign?.surveyId ?? survey);
  const setView = useContext(SetAssistantView);
  useLayoutEffect(() => {
    setView?.({
      page: "Responses",
      surveyId: survey || undefined,
      campaignId,
      mode: tests ? "practice" : "phone",
      pageNumber: page,
    });
    return () => setView?.();
  }, [setView, survey, campaignId, tests, page]);
  useEffect(() => {
    const { survey, page } = query;
    const abort = new AbortController();
    const params = new URLSearchParams({ mode: tests ? "practice" : "phone", page: String(page) });
    if (campaignId !== undefined) params.set("campaign", campaignId);
    else if (survey) params.set("survey", survey);
    setError("");
    setData(undefined);
    request<Page>(`responses?${params}`, undefined, abort.signal)
      .then((result) => {
        if (abort.signal.aborted) return;
        if (campaignId !== undefined && result.campaign?.id !== campaignId.toLowerCase()) {
          setError("Campaign not found.");
          return;
        }
        setData(result);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [query, tests, campaignId, request]);
  return (
    <main className="workspace responses">
      <Toolbar>
        <button type="button" disabled={!data && !error} onClick={() => load({ ...query })}>
          <RefreshCw />
          Refresh
        </button>
      </Toolbar>
      <div className="response-filters">
        <nav aria-label="Response source">
          <a href="#responses" aria-current={!tests ? "page" : undefined}>
            Calls
          </a>
          <a href="#responses/tests" aria-current={tests ? "page" : undefined}>
            Test runs
          </a>
        </nav>
        {filtered ? (
          <a className="clear-campaign" href="#responses">
            <X size={14} aria-hidden="true" /> Clear campaign filter
          </a>
        ) : (
          <select
            aria-label="Filter by survey"
            value={survey}
            onChange={(e) => {
              load({ survey: e.target.value, page: 1 });
            }}
          >
            <option value="">All surveys</option>
            {surveys.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} · {s.language}
              </option>
            ))}
          </select>
        )}
      </div>
      {data?.campaign && (
        <div className="response-campaign">
          <small>Campaign{selected && ` · ${selected.title} · ${selected.language}`}</small>
          <h2>{data.campaign.name}</h2>
        </div>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading responses…</p>
      ) : data.items.length ? (
        <>
          <section aria-label="Saved answers" className="response-list">
            {data.items.map((item) => {
              const s = byId.get(item.surveyId);
              return s ? (
                <ResponseRow key={item.id} item={item} survey={s} filtered={filtered} />
              ) : null;
            })}
          </section>
          <div className="response-pages">
            <small>
              {(page - 1) * data.size + 1}–{(page - 1) * data.size + data.items.length} of{" "}
              {data.total}
            </small>
            {data.total > data.size && (
              <>
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={page === 1}
                  onClick={() => go(page - 1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={page * data.size >= data.total}
                  onClick={() => go(page + 1)}
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <EmptyResponses survey={selected} tests={tests} campaign={filtered} />
      )}
    </main>
  );
}
