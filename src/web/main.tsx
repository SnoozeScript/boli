import "@fontsource-variable/dm-sans";
import "@fontsource/noto-sans-bengali/bengali-600.css";
import "@fontsource/noto-sans-devanagari/devanagari-600.css";
import "@fontsource/noto-sans-kannada/kannada-600.css";
import "./style.css";
import "./home.css";
import { Languages, Phone, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Draft, languages, type Survey, type Workspace } from "../shared";
import { example } from "./example";
import { Dashboard, Footer, Header, Home, Login } from "./pages";

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/workspace/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error((await response.json()).error || "Please try again");
  return response.json();
}

function App() {
  const [draft, setDraft] = useState(example("English"));
  const [saved, setSaved] = useState("");
  const [workspace, setWorkspace] = useState<Workspace>();
  const [page, setPage] = useState(location.hash);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const route = () => {
      setPage(location.hash);
      setMessage("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", route);
    fetch("/api/auth/get-session")
      .then((res) => res.json())
      .then(async (session) => {
        if (!session?.user) return;
        const data = await request<Workspace>("data");
        setName(session.user.name || session.user.email);
        setWorkspace(data);
      })
      .catch(() => setMessage("Unable to load your session. Please refresh."))
      .finally(() => setLoading(false));
    return () => window.removeEventListener("hashchange", route);
  }, []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const valid = draft.title.trim() && draft.questions.every((q) => q.trim());
  const isExample =
    JSON.stringify(draft.questions) === JSON.stringify(example(draft.language).questions);
  const update = (next: Draft, id = "") => {
    setDraft(next);
    setSaved(id);
    setMessage("");
  };
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setMessage("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Try again");
    } finally {
      setBusy(false);
    }
  };
  const refresh = async () => setWorkspace(await request<Workspace>("data"));
  const save = async () => {
    const survey = await request<Survey>("surveys", draft);
    setSaved(survey.id);
  };
  const home = !["#signin", "#signup", "#studio", "#dashboard"].includes(page);
  const header = (
    <Header
      user={name}
      home={home}
      logout={() =>
        run(async () => {
          const res = await fetch("/api/auth/sign-out", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          });
          if (!res.ok) throw new Error("Sign out failed. Try again.");
          location.replace("#home");
          location.reload();
        })
      }
    />
  );
  if (home)
    return (
      <>
        {header}
        <Home signedIn={!!workspace} />
      </>
    );
  if (loading)
    return (
      <>
        {header}
        <main>
          <p>Loading…</p>
        </main>
      </>
    );
  if (!workspace)
    return (
      <>
        {header}
        <Login key={page} signup={page === "#signup"} />
      </>
    );
  if (page !== "#studio")
    return (
      <>
        {header}
        {message && <p role="status">{message}</p>}
        <Dashboard
          user={name}
          workspace={workspace}
          refresh={() => run(refresh)}
          open={(s) => {
            update(
              s === null
                ? { title: "", language: "English", questions: [""] }
                : (s ?? example("English")),
              s?.id,
            );
            location.hash = "#studio";
          }}
        />
      </>
    );
  return (
    <>
      {header}
      <main>
        <div className="heading">
          <div>
            <h1>Voice surveys</h1>
            <p>Ask a question by phone. Collect answers in the caller’s language.</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => update({ title: "", language: draft.language, questions: [""] })}
          >
            <Plus />
            New survey
          </button>
        </div>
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
                  disabled={!valid || !!saved}
                  onClick={() =>
                    run(async () => {
                      await save();
                      await refresh();
                      setMessage("Survey saved");
                    })
                  }
                >
                  <Save />
                  {saved ? "Saved" : "Save survey"}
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
              {!workspace.live
                ? "Phone calls are off for this account."
                : !saved
                  ? "Save the survey before placing a call."
                  : "Only call people who agreed to take part."}
            </div>
            {workspace.live && saved && (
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
    </>
  );
}
const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <>
      <App />
      <Footer />
    </>,
  );
}
