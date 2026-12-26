import {
  ArrowUp,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  FileText,
  Languages,
  PhoneCall,
  PhoneOutgoing,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { toForm } from "../builder";
import { type Call, type Language, languages, type Workspace } from "../shared";
import { type CallRequest, DirectCall, evidence, hasResponse } from "./DirectCall";
import { DispatchPanel } from "./DispatchPanel";
import { SetAssistantView, StartSurvey, Toolbar } from "./Sidebar";

function SurveyStarter({ first }: { first: boolean }) {
  const start = useContext(StartSurvey);
  const [question, setQuestion] = useState("");
  const [language, setLanguage] = useState<Language>("English");
  const text = question.trim();
  return (
    <section className="survey-starter">
      <h2>{first ? "Create your first survey" : "Start a voice survey"}</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (text) start?.(toForm({ title: "", language, questions: [text] }));
        }}
      >
        <textarea
          rows={2}
          aria-label="First survey question"
          placeholder="Write your first question…"
          maxLength={400}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="row">
          <label className="starter-language">
            <Languages aria-hidden="true" />
            {language}
            <ChevronDown aria-hidden="true" />
            <select
              aria-label="Survey language"
              value={language}
              onChange={(event) => setLanguage(event.target.value as Language)}
            >
              {languages.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <button
            className="cta"
            type="submit"
            disabled={!text || !start}
            title="Continue in Studio"
            aria-label="Continue in Studio"
          >
            <ArrowUp aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}

export function Dashboard({
  workspace,
  page,
  busy,
  refresh,
  request,
  onUpdate,
}: {
  workspace: Workspace;
  page: string;
  busy: boolean;
  refresh: () => void;
  request: CallRequest;
  onUpdate: (call: Call) => void;
}) {
  const overview = page === "#dashboard";
  const { surveys, calls } = workspace;
  const [search, setSearch] = useState("");
  const setView = useContext(SetAssistantView);
  useLayoutEffect(() => {
    if (!search.trim()) return;
    setView?.({ page: overview ? "Dashboard" : "Surveys", search: search.trim().slice(0, 100) });
    return () => setView?.();
  }, [setView, overview, search]);
  const searchInput = useRef<HTMLInputElement>(null);
  const [calling, setCalling] = useState<string>();
  const query = search.trim().toLowerCase();
  const filtered = surveys.filter((s) =>
    [s.title, s.language].some((text) => text.toLowerCase().includes(query)),
  );
  const byId = new Map(surveys.map((s) => [s.id, s]));
  const selected = workspace.live && calling && byId.get(calling);
  const create = (
    <a href="#studio" className="cta">
      <Plus />
      New survey
    </a>
  );
  if (page === "#surveys" && !surveys.length)
    return (
      <main className="workspace first-survey">
        <h2>Create your first survey</h2>
        <p>Start with a question or draft a survey with AI.</p>
        {create}
      </main>
    );
  return (
    <main className="workspace dashboard" data-overview={overview}>
      <Toolbar>
        {overview && surveys.length > 0 && (
          <button
            type="button"
            className="plain overview-trigger"
            popoverTarget="survey-overview"
            aria-label="Survey overview"
            title="Survey overview"
          >
            <ChartColumn />
            <span>Overview</span>
          </button>
        )}
        {create}
      </Toolbar>
      {overview && <SurveyStarter first={!surveys.length} />}
      {overview && surveys.length > 0 && (
        <section popover="auto" id="survey-overview" aria-label="Survey overview">
          <div className="row">
            <h2>Overview</h2>
            <button type="button" className="plain" onClick={refresh} disabled={busy}>
              <RefreshCw />
              {busy ? "Refreshing…" : "Refresh"}
            </button>
          </div>
          <div className="stats">
            <div>
              Saved surveys<strong>{surveys.length}</strong>
            </div>
            <div>
              Languages<strong>{new Set(surveys.map((s) => s.language)).size}</strong>
            </div>
            <div>
              <a href="#responses">
                Recent responses
                <strong>{calls.filter((c) => hasResponse(c, byId.get(c.surveyId))).length}</strong>
              </a>
            </div>
          </div>
        </section>
      )}
      {page !== "#calls" && surveys.length > 0 && (
        <section className="history survey-history">
          <div className="row">
            <h2>{overview ? "Recent surveys" : "All surveys"}</h2>
            <div className="search">
              <Search aria-hidden="true" />
              <input
                ref={searchInput}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={overview ? "Search" : "Search by name or language"}
                title="Search by name or language"
                aria-label="Search surveys"
              />
            </div>
          </div>
          {filtered.length === 0 ? (
            <div className="no-matches">
              <p>No surveys match your search.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  searchInput.current?.focus();
                }}
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="survey-list" data-live={workspace.live}>
              <div className="list-labels" aria-hidden="true">
                <span>Survey</span>
                <span>Questions</span>
              </div>
              <ul className="surveys">
                {(overview && !query ? filtered.slice(0, 5) : filtered).map((s) => (
                  <li key={s.id}>
                    <a
                      href={`#studio/${s.id}`}
                      aria-label={`${s.title}, ${s.language}, ${s.questions.length} ${s.questions.length === 1 ? "question" : "questions"}`}
                    >
                      <FileText aria-hidden="true" />
                      <b>{s.title}</b>
                      <small>{s.language}</small>
                      <span className="question-count">
                        {s.questions.length}
                        <span>{s.questions.length === 1 ? "question" : "questions"}</span>
                      </span>
                    </a>
                    {workspace.live && (
                      <button
                        type="button"
                        className="survey-call"
                        aria-label={`Call with ${s.title} in ${s.language}`}
                        aria-haspopup="dialog"
                        disabled={busy}
                        onClick={() => setCalling(s.id)}
                      >
                        <PhoneOutgoing aria-hidden="true" />
                        Call
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {overview && surveys.length > 5 && !query && (
            <a className="view-all" href="#surveys">
              View all surveys
            </a>
          )}
        </section>
      )}
      {page === "#calls" && workspace.liveAgent && (
        <DispatchPanel agent={workspace.liveAgent} request={request} />
      )}
      {(page === "#calls" || (overview && calls.length > 0)) && (
        <section className="history">
          <div className="row">
            <h2>{overview ? "Recent calls" : "Latest 100 calls"}</h2>
            <button type="button" onClick={refresh} disabled={busy}>
              <RefreshCw />
              {busy ? "Refreshing…" : "Refresh"}
            </button>
          </div>
          {calls.length === 0 ? (
            <div className="no-calls">
              <PhoneCall aria-hidden="true" />
              No calls yet
            </div>
          ) : (
            (overview ? calls.slice(0, 5) : calls).map((call) => {
              const survey = byId.get(call.surveyId);
              return (
                <details key={call.id} className="call-entry">
                  <summary>
                    <ChevronRight aria-hidden="true" />
                    <div>
                      <b>{survey?.title}</b>
                      <small>
                        {call.spokenLanguage ?? survey?.language} ·{" "}
                        {call.campaignId
                          ? "Campaign"
                          : call.mode === "phone"
                            ? "Phone"
                            : "Practice"}
                      </small>
                    </div>
                    <time dateTime={call.createdAt}>
                      {new Date(call.createdAt).toLocaleString(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </time>
                    <span data-connected={call.status === "connected"}>
                      {call.status.replaceAll("_", " ")}
                    </span>
                  </summary>
                  {evidence(call) && <p>{evidence(call)}</p>}
                  {hasResponse(call, survey)
                    ? call.answers?.map((answer, i) => (
                        <p key={String(i + 1)}>
                          {survey?.questions[i]}
                          <strong>{answer || "No answer"}</strong>
                        </p>
                      ))
                    : !call.quality && <p>No answers recorded.</p>}
                  {survey && (
                    <a className="view-all" href={`#studio/${survey.id}`}>
                      Open survey
                    </a>
                  )}
                </details>
              );
            })
          )}
          {overview && calls.length > 5 && (
            <a className="view-all" href="#calls">
              View call history
            </a>
          )}
        </section>
      )}
      {selected && (
        <DirectCall
          key={selected.id}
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
