import "@fontsource-variable/dm-sans";
import "./style.css";
import {
  ArrowRight,
  AudioLines,
  Check,
  CirclePlay,
  Languages,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Volume2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Draft, languages, type Survey, type Workspace } from "../shared";
import { example, samples } from "./example";
import { Dashboard, Header, Home, Login } from "./pages";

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
      window.speechSynthesis?.cancel();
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
  const [answers, setAnswers] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(false);
  const valid = draft.title.trim() && draft.questions.every((q) => q.trim());
  const isExample =
    JSON.stringify(draft.questions) === JSON.stringify(example(draft.language).questions);
  const update = (next: Draft, id = "") => {
    window.speechSynthesis?.cancel();
    setDraft(next);
    setSaved(id);
    setMessage("");
    setResult(false);
    setAnswers([]);
    setRunning(false);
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
    if (saved) return saved;
    const survey = await request<Survey>("surveys", draft);
    setSaved(survey.id);
    return survey.id;
  };
  function listen() {
    const line = draft.questions[answers.length];
    if (!line || !window.speechSynthesis) return;
    const speech = new SpeechSynthesisUtterance(line);
    speech.lang = samples[draft.language][0];
    speech.onerror = () => setMessage("Audio unavailable. Try another device voice.");
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  }
  function begin() {
    setRunning(true);
    setAnswers([]);
    setResult(false);
    setMessage("");
  }
  const header = (
    <Header
      user={name}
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
  if (!page || page === "#home")
    return (
      <>
        {header}
        <Home />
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
  if (page !== "#demo" && !workspace)
    return (
      <>
        {header}
        <Login key={page} signup={page === "#signup"} />
      </>
    );
  if (workspace && page !== "#studio" && page !== "#demo")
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
            disabled={busy || running}
            onClick={() => update({ title: "", language: draft.language, questions: [""] })}
          >
            <Plus />
            New survey
          </button>
        </div>
        {message && <p role="status">{message}</p>}
        <div className="layout">
          <section className="sheet">
            <fieldset disabled={running || busy}>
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
                {workspace ? (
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
                ) : (
                  <button
                    type="button"
                    className="plain"
                    onClick={() => update(example(draft.language))}
                  >
                    <RotateCcw />
                    Load example
                  </button>
                )}
              </div>
            </fieldset>
          </section>
          <aside>
            <section className="preview">
              <div className="row">
                <span>
                  <i /> Practice call
                </span>
                <span>{draft.language}</span>
              </div>
              {!running && !result && (
                <>
                  <svg viewBox="0 0 320 96" aria-hidden="true" className="wave">
                    {Array.from({ length: 65 }, (_, i) => {
                      const height =
                        3 +
                        Math.abs(Math.sin(i * 1.71)) *
                          (13 + 66 * Math.exp(-(((i - 31) / 12) ** 2)) + 25 * Math.sin(i / 4) ** 2);
                      return (
                        <rect
                          key={String(i * 5)}
                          x={i * 5}
                          y={(96 - height) / 2}
                          width="3"
                          height={height}
                          rx="2"
                        />
                      );
                    })}
                  </svg>
                  <h2>{draft.title || "Untitled survey"}</h2>
                  <p>
                    {draft.questions.length}{" "}
                    {draft.questions.length === 1 ? "question" : "questions"} · Browser preview
                  </p>
                  <button
                    className="accent"
                    type="button"
                    disabled={busy || !valid}
                    onClick={begin}
                  >
                    <CirclePlay />
                    Start practice
                  </button>
                </>
              )}
              {running && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const answer = String(new FormData(form).get("answer")).trim();
                    if (!answer) return;
                    window.speechSynthesis?.cancel();
                    const next = [...answers, answer];
                    setAnswers(next);
                    form.reset();
                    if (next.length === draft.questions.length) {
                      setResult(true);
                      setRunning(false);
                      if (workspace)
                        run(async () => {
                          const id = await save();
                          await request(`surveys/${id}/calls`, {
                            id: crypto.randomUUID(),
                            mode: "practice",
                            answers: next,
                          });
                          await refresh();
                        });
                    }
                  }}
                >
                  <div className="row">
                    <small>
                      Question {answers.length + 1} of {draft.questions.length}
                    </small>
                    {"speechSynthesis" in window && (
                      <button type="button" className="plain" onClick={listen}>
                        <Volume2 />
                        Listen
                      </button>
                    )}
                  </div>
                  <h2>{draft.questions[answers.length]}</h2>
                  <textarea
                    rows={3}
                    aria-label="Your answer"
                    name="answer"
                    placeholder="Type your answer…"
                    required
                    maxLength={2000}
                  />
                  <button type="submit" className="accent">
                    {answers.length === draft.questions.length - 1
                      ? "See answers"
                      : "Next question"}
                    <ArrowRight />
                  </button>
                  <button className="plain" type="button" onClick={() => update(draft, saved)}>
                    End practice
                  </button>
                </form>
              )}
              {result && (
                <>
                  <h2>
                    <Check /> Practice complete
                  </h2>
                  {answers.map((a, i) => (
                    <p key={String(i + 1)}>
                      {draft.questions[i]}
                      <strong>{a}</strong>
                    </p>
                  ))}
                  <button type="button" className="accent" onClick={begin} disabled={busy}>
                    <RotateCcw />
                    Practice again
                  </button>
                </>
              )}
            </section>
            <div className="note">
              {workspace
                ? "Practice answers are saved in your workspace."
                : "Try the example in 12 languages. Practice answers stay in this tab. No phone call is placed."}
            </div>
            {workspace?.live && saved && !running && (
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
        <footer>
          <AudioLines /> Boli <span>Telephony powered by Sarvam Voice Agents</span>
        </footer>
      </main>
    </>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
