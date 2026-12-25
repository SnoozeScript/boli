import { Languages, Phone, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { type Draft, languages, type Survey, type Workspace } from "../shared";
import { authClient, type Member } from "./auth";
import { Dashboard } from "./Dashboard";
import { example } from "./example";

async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/workspace/${path}`, {
    signal,
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error || "Could not load the workspace. Please try again.");
  }
  return response.json();
}

export function WorkspacePage({ user, page }: { user: Member; page: string }) {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { refetch } = authClient.useSession();
  useEffect(() => {
    const controller = new AbortController();
    request<Workspace>("data", undefined, controller.signal)
      .then(setWorkspace)
      .catch((e) => {
        if (!controller.signal.aborted) {
          setMessage(e.message);
          void refetch();
        }
      });
    return () => controller.abort();
  }, [refetch]);
  async function refresh() {
    setBusy(true);
    setMessage("");
    try {
      setWorkspace(await request<Workspace>("data"));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not refresh.");
      await refetch();
    } finally {
      setBusy(false);
    }
  }
  if (!workspace)
    return (
      <main className="waiting">
        {message ? (
          <>
            <p role="alert">{message}</p>
            <button type="button" onClick={refresh} disabled={busy}>
              Try again
            </button>
          </>
        ) : (
          "Loading your workspace…"
        )}
      </main>
    );
  const id = page.split("/")[1];
  const existing = workspace.surveys.find((s) => s.id === id);
  if (id && id !== "template" && !existing)
    return (
      <main className="waiting">
        <p>Survey not found.</p>
        <a className="cta" href="#dashboard">
          Return to dashboard
        </a>
      </main>
    );
  return (
    <>
      {message && <p role="alert">{message}</p>}
      {page === "#dashboard" ? (
        <Dashboard
          name={user.name || user.email}
          workspace={workspace}
          refresh={refresh}
          busy={busy}
        />
      ) : (
        <Studio
          key={page}
          existing={existing}
          template={id === "template"}
          live={workspace.live}
          onSave={(survey) => {
            setWorkspace(
              (current) => current && { ...current, surveys: [survey, ...current.surveys] },
            );
            location.replace(`#studio/${survey.id}`);
          }}
          refresh={refresh}
        />
      )}
    </>
  );
}

function Studio({
  existing,
  template,
  live,
  onSave,
  refresh,
}: {
  existing?: Survey;
  template: boolean;
  live: boolean;
  onSave: (survey: Survey) => void;
  refresh: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft>(
    () =>
      existing ??
      (template ? example("English") : { title: "", language: "English", questions: [""] }),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const { refetch } = authClient.useSession();
  const valid = draft.title.trim() && draft.questions.every((q) => q.trim());
  const isExample =
    JSON.stringify(draft.questions) === JSON.stringify(example(draft.language).questions);
  const saved =
    existing &&
    existing.title === draft.title &&
    existing.language === draft.language &&
    JSON.stringify(existing.questions) === JSON.stringify(draft.questions)
      ? existing.id
      : "";
  function update(next: Draft) {
    setDraft(next);
    setMessage("");
    setError("");
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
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
  return (
    <main className="workspace studio">
      <div className="heading">
        <div>
          <h1>{existing ? "Survey details" : "New survey"}</h1>
          <p>
            {existing
              ? "Save edits as a copy to keep earlier responses with the original survey."
              : "Choose the call language and write up to ten questions."}
          </p>
        </div>
        <a href="#dashboard" className="return-link">
          All surveys
        </a>
      </div>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <div className="layout">
        <section className="sheet">
          <fieldset disabled={busy}>
            <div className="fields">
              <label>
                Survey name
                <input
                  maxLength={100}
                  value={draft.title}
                  placeholder="Untitled survey"
                  onChange={(e) => update({ ...draft, title: e.target.value })}
                />
              </label>
              <label>
                <span>
                  <Languages /> Call language
                </span>
                <select
                  value={draft.language}
                  onChange={(e) => {
                    const language = e.target.value as Draft["language"];
                    update({
                      ...draft,
                      language,
                      questions: isExample ? example(language).questions : draft.questions,
                    });
                  }}
                >
                  {languages.map((language) => (
                    <option key={language}>{language}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="row">
              <h2>Questions</h2>
              <small>{draft.questions.length} / 10</small>
            </div>
            {draft.questions.map((question, i) => (
              <div className="question" key={String(i + 1)}>
                <b>{i + 1}</b>
                <textarea
                  rows={2}
                  aria-label={`Question ${i + 1}`}
                  value={question}
                  maxLength={400}
                  placeholder="Type a question…"
                  onChange={(e) =>
                    update({ ...draft, questions: draft.questions.with(i, e.target.value) })
                  }
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={`Delete question ${i + 1}`}
                  disabled={draft.questions.length === 1}
                  onClick={() =>
                    update({ ...draft, questions: draft.questions.filter((_, j) => j !== i) })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <div className="row actions">
              <button
                type="button"
                className="plain"
                disabled={draft.questions.length === 10}
                onClick={() => update({ ...draft, questions: [...draft.questions, ""] })}
              >
                <Plus />
                Add question
              </button>
              <button
                type="button"
                className="cta"
                disabled={!valid || !!saved}
                onClick={() =>
                  run(async () => {
                    const survey = await request<Survey>("surveys", {
                      title: draft.title,
                      language: draft.language,
                      questions: draft.questions,
                    });
                    onSave(survey);
                  })
                }
              >
                <Save />
                {saved ? "Saved" : existing ? "Save as copy" : "Save survey"}
              </button>
            </div>
          </fieldset>
        </section>
        <aside>
          <section className="preview">
            <span>
              <Phone /> Phone survey
            </span>
            <h2>{draft.title || "Untitled survey"}</h2>
            <p>
              {draft.language} · {draft.questions.length}{" "}
              {draft.questions.length === 1 ? "question" : "questions"}
            </p>
          </section>
          <div className="note">
            {!live
              ? "Phone calls are off for this account."
              : !saved
                ? "Save the survey before placing a call."
                : "Only call people who agreed to take part."}
          </div>
          {live && saved && (
            <form
              className="sheet phone"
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
                  setMessage("Call submitted. Refresh results after the call.");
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
        </aside>
      </div>
    </main>
  );
}
