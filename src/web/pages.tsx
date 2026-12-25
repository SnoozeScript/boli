import {
  ArrowRight,
  AudioLines,
  ClipboardList,
  Languages,
  LogOut,
  PhoneCall,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import type { Survey, Workspace } from "../shared";
import { CampaignPreview } from "./CampaignPreview";
import mark from "./mark.webp";

export function Header({ user, logout }: { user?: string; logout: () => void }) {
  return (
    <header>
      <nav>
        <a href="#home" className="brand">
          <img src={mark} alt="" />
          <b>Boli</b>
          <span className="scripts" aria-hidden="true">
            <span lang="hi">बोली</span>
            <span lang="bn">বলি</span>
            <span lang="gu">બોલી</span>
          </span>
        </a>
        {user ? (
          <div className="links">
            <a href="#dashboard">Dashboard</a>
            <button type="button" onClick={logout}>
              <LogOut />
              Sign out
            </button>
          </div>
        ) : (
          <div className="links">
            <a href="#signin">Sign in</a>
            <a className="cta" href="#signup">
              Get started
              <ArrowRight />
            </a>
          </div>
        )}
      </nav>
    </header>
  );
}

export function Home({ signedIn }: { signedIn: boolean }) {
  return (
    <main className="home">
      <section className="hero">
        <div className="intro">
          <h1>
            Your voice.
            <br />
            <em>Your dialect.</em>
          </h1>
          <p>
            Boli helps NGOs run phone surveys in remote communities. People can answer in their own
            words, on any phone, without an app or mobile data.
          </p>
          <a className="cta" href={signedIn ? "#dashboard" : "#signup"}>
            {signedIn ? "Open dashboard" : "Create a survey"} <ArrowRight />
          </a>
        </div>
        <CampaignPreview />
      </section>
      <section className="steps">
        <article>
          <ClipboardList />
          <h2>Plan your survey</h2>
          <p>
            Choose a local language and write the questions your field team would ask in person.
          </p>
        </article>
        <article>
          <PhoneCall />
          <h2>Reach people by phone</h2>
          <p>
            With their consent, a voice agent calls each participant and listens to their answers.
          </p>
        </article>
        <article>
          <Languages />
          <h2>Review responses</h2>
          <p>Read each answer beside its question and decide where a follow-up visit would help.</p>
        </article>
      </section>
      <footer>
        <AudioLines /> Boli <span>Built with Sarvam Voice Agents</span>
      </footer>
    </main>
  );
}

export function Login({ signup }: { signup: boolean }) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <main className="auth">
      <form
        className="sheet"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = Object.fromEntries(new FormData(e.currentTarget));
          setPending(true);
          setMessage("");
          try {
            const res = await fetch(`/api/auth/${signup ? "sign-up" : "sign-in"}/email`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(form),
            });
            if (!res.ok) {
              setMessage((await res.json()).message || "Please check your details.");
              return;
            }
            location.replace("#dashboard");
            location.reload();
          } catch {
            setMessage("Unable to connect. Try again.");
          } finally {
            setPending(false);
          }
        }}
      >
        <h1>{signup ? "Create your account" : "Welcome back"}</h1>
        <p>
          {signup
            ? "Save surveys and review responses in your workspace."
            : "Sign in to your Boli dashboard."}
        </p>
        {signup && (
          <label>
            Name
            <input name="name" required autoComplete="name" maxLength={80} />
          </label>
        )}
        <label>
          Email
          <input type="email" name="email" required autoComplete="email" />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            required
            minLength={10}
            maxLength={128}
            placeholder={signup ? "At least 10 characters" : ""}
            autoComplete={signup ? "new-password" : "current-password"}
          />
        </label>
        {message && <p role="alert">{message}</p>}
        <button className="cta" disabled={pending} type="submit">
          {signup ? "Create account" : "Sign in"}
          <ArrowRight />
        </button>
        <p>
          {signup ? "Already have an account?" : "New to Boli?"}{" "}
          <a href={signup ? "#signin" : "#signup"}>{signup ? "Sign in" : "Create an account"}</a>
        </p>
      </form>
    </main>
  );
}

export function Dashboard({
  workspace,
  user,
  open,
  refresh,
}: {
  workspace: Workspace;
  user: string;
  open: (survey?: Survey | null) => void;
  refresh: () => void;
}) {
  const [filter, setFilter] = useState("");
  const { surveys, calls } = workspace;
  const history = calls.filter((c) => !filter || c.mode === filter);
  return (
    <main className="dashboard">
      <div className="heading">
        <div>
          <h1>Dashboard</h1>
          <p>Welcome, {user}</p>
        </div>
        <button type="button" onClick={() => open(null)}>
          <Plus />
          New survey
        </button>
      </div>
      <section className="stats">
        <div>
          Saved surveys<strong>{surveys.length}</strong>
        </div>
        <div>
          Survey languages<strong>{new Set(surveys.map((s) => s.language)).size}</strong>
        </div>
        <div>
          Recent responses<strong>{calls.filter((c) => c.answers?.some(Boolean)).length}</strong>
        </div>
      </section>
      <section className="sheet history">
        <div className="row">
          <h2>Your surveys</h2>
          <button type="button" onClick={refresh}>
            <RefreshCw />
            Refresh
          </button>
        </div>
        {surveys.length === 0 && (
          <div className="empty">
            <h2>Drinking water access</h2>
            <p>
              Start with questions about water sources, collection time and availability in the past
              week.
            </p>
            <button type="button" onClick={() => open(undefined)}>
              Use template <ArrowRight />
            </button>
          </div>
        )}
        {surveys.map((s) => (
          <button type="button" className="surveyRow" key={s.id} onClick={() => open(s)}>
            <span>{s.title}</span>
            <small>
              {s.language} · {s.questions.length} questions
            </small>
            <ArrowRight />
          </button>
        ))}
      </section>
      <section className="sheet history">
        <div className="row">
          <h2>Recent calls</h2>
          {calls.some((call) => call.mode === "practice") && (
            <select
              aria-label="Filter calls"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">All calls</option>
              <option value="practice">Practice</option>
              <option value="phone">Phone</option>
            </select>
          )}
        </div>
        {!workspace.live && <p>Phone calls are off. You can still create and save surveys.</p>}
        {!history.length && <p>No calls to show.</p>}
        {history.map((call) => {
          const survey = surveys.find((s) => s.id === call.surveyId);
          return (
            <details key={call.id}>
              <summary>
                {survey?.title} · {survey?.language} · {call.mode} · {call.status.replace("_", " ")}{" "}
                · {new Date(call.createdAt).toLocaleString()}
              </summary>
              {call.answers?.map((answer, i) => (
                <p key={String(i + 1)}>
                  {survey?.questions[i]}
                  <strong>{answer || "No answer"}</strong>
                </p>
              )) ?? "No answers recorded"}
            </details>
          );
        })}
      </section>
    </main>
  );
}
