import {
  ChevronRight,
  FileText,
  Languages,
  MessageSquareText,
  PhoneCall,
  PhoneOutgoing,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { useState } from "react";
import type { Call, Workspace } from "../shared";
import { type CallRequest, DirectCall, evidence, hasResponse } from "./DirectCall";
import { DispatchPanel } from "./DispatchPanel";
import { Toolbar } from "./Sidebar";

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
  if (page !== "#calls" && !surveys.length)
    return (
      <main className="workspace first-survey">
        <FileText aria-hidden="true" />
        <h2>No surveys yet</h2>
        <p>Start with a question or draft a survey with AI.</p>
        {create}
      </main>
    );
  return (
    <main className="workspace dashboard">
      <Toolbar>{create}</Toolbar>
      {overview && (
        <section className="stats" aria-label="Survey overview">
          <div>
            <FileText aria-hidden="true" />
            Saved surveys<strong>{surveys.length}</strong>
          </div>
          <div>
            <Languages aria-hidden="true" />
            Languages<strong>{new Set(surveys.map((s) => s.language)).size}</strong>
          </div>
          <div>
            <MessageSquareText aria-hidden="true" />
            <a href="#responses">
              Recent responses
              <strong>{calls.filter((c) => hasResponse(c, byId.get(c.surveyId))).length}</strong>
            </a>
          </div>
        </section>
      )}
      {page !== "#calls" && (
        <section className="sheet history">
          <div className="row">
            <h2>{overview ? "Recent surveys" : "All surveys"}</h2>
            {surveys.length > 0 && (
              <div className="search">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or language"
                  aria-label="Search surveys"
                />
              </div>
            )}
          </div>
          {filtered.length === 0 ? (
            <p>No surveys match your search.</p>
          ) : (
            <ul className="surveys">
              {(overview && !query ? filtered.slice(0, 5) : filtered).map((s) => (
                <li key={s.id}>
                  <a href={`#studio/${s.id}`}>
                    <FileText aria-hidden="true" />
                    <b>{s.title}</b>
                    <small>
                      {s.language} · {s.questions.length}{" "}
                      {s.questions.length === 1 ? "question" : "questions"}
                    </small>
                    <span>Open</span>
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
      {page !== "#surveys" && (
        <section className="sheet history">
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
