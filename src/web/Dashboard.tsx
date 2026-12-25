import {
  FileText,
  Languages,
  MessageSquareText,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { useState } from "react";
import type { Workspace } from "../shared";
import pump from "./hand-pump.webp";

export function Dashboard({
  workspace,
  name,
  busy,
  refresh,
}: {
  workspace: Workspace;
  name: string;
  busy: boolean;
  refresh: () => void;
}) {
  const { surveys, calls } = workspace;
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const filtered = surveys.filter((s) =>
    [s.title, s.language].some((text) => text.toLowerCase().includes(query)),
  );
  const byId = new Map(surveys.map((s) => [s.id, s]));
  return (
    <main className="workspace dashboard">
      <div className="heading">
        <div>
          <h1>Dashboard</h1>
          <p>Welcome, {name}</p>
        </div>
        <a href="#studio" className="cta">
          <Plus />
          New survey
        </a>
      </div>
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
          Recent responses<strong>{calls.filter((c) => c.answers?.some(Boolean)).length}</strong>
        </div>
      </section>
      <section className="sheet history">
        <div className="row">
          <h2>Your surveys</h2>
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
        {surveys.length === 0 ? (
          <div className="template">
            <div>
              <small>Survey template</small>
              <h3>Drinking water access</h3>
              <p>Start with three questions about water sources, travel time and availability.</p>
              <a className="cta" href="#studio/template">
                Use template
              </a>
            </div>
            <img src={pump} alt="" width="640" height="291" />
          </div>
        ) : filtered.length === 0 ? (
          <p>No surveys match your search.</p>
        ) : (
          <ul className="surveys">
            {filtered.map((s) => (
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
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="sheet history">
        <div className="row">
          <h2>Recent calls</h2>
          <button type="button" onClick={refresh} disabled={busy}>
            <RefreshCw />
            {busy ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {!workspace.live && (
          <p>Phone calls are off for this account. You can still create and save surveys.</p>
        )}
        {calls.length === 0 ? (
          <div className="no-calls">
            <PhoneCall aria-hidden="true" />
            No calls yet
          </div>
        ) : (
          calls.map((call) => {
            const survey = byId.get(call.surveyId);
            return (
              <details key={call.id}>
                <summary>
                  {survey?.title} · {survey?.language} · {call.mode} ·{" "}
                  {call.status.replaceAll("_", " ")} · {new Date(call.createdAt).toLocaleString()}
                </summary>
                {call.answers?.map((answer, i) => (
                  <p key={String(i + 1)}>
                    {survey?.questions[i]}
                    <strong>{answer || "No answer"}</strong>
                  </p>
                )) ?? <p>No answers recorded.</p>}
              </details>
            );
          })
        )}
      </section>
    </main>
  );
}
