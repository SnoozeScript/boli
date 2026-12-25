import { FileText, ListChecks, LogOut, PhoneCall, Plus, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { Survey, Workspace } from "../shared";
import mark from "./mark.webp";
import { SurveyExample } from "./SurveyExample";
import voices from "./voices.webp";

function Brand() {
  return (
    <a href="#home" className="brand" aria-label="Boli home">
      <img src={mark} alt="" />
      <b>Boli</b>
    </a>
  );
}

export function Header({
  user,
  home,
  logout,
}: {
  user?: string;
  home: boolean;
  logout: () => void;
}) {
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      if (window.scrollY > 32) setFloating(true);
      else if (window.scrollY <= 8) setFloating(false);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header data-floating={floating}>
      <nav aria-label="Main">
        <Brand />
        {user && !home ? (
          <div className="links">
            <a href="#dashboard">Dashboard</a>
            <button type="button" onClick={logout}>
              <LogOut />
              Sign out
            </button>
          </div>
        ) : (
          <a className="cta" href={user ? "#dashboard" : "#signup"}>
            {user ? "Dashboard" : "Get started"}
          </a>
        )}
      </nav>
    </header>
  );
}

export function Footer() {
  const project = "https://github.com/SnoozeScript/boli";
  return (
    <footer>
      <div className="footer-main">
        <div>
          <Brand />
          <p>Open-source voice surveys</p>
        </div>
        <div className="footer-links">
          <a href={project} target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a href={`${project}/blob/main/SETUP.md`} target="_blank" rel="noreferrer">
            Setup guide
          </a>
          <a href={`${project}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
            AGPL-3.0
          </a>
        </div>
      </div>
      <div className="footer-base">
        <small>© {new Date().getFullYear()} Boli</small>
        <a href="https://docs.sarvam.ai/voice-agents/overview" target="_blank" rel="noreferrer">
          Built with Sarvam Voice Agents
        </a>
        <button
          className="footer-top"
          type="button"
          onClick={() => {
            document
              .querySelector<HTMLAnchorElement>("header .brand")
              ?.focus({ preventScroll: true });
            window.scrollTo(0, 0);
          }}
        >
          Back to top
        </button>
      </div>
    </footer>
  );
}

function Voices() {
  return (
    <div className="voices" aria-hidden="true">
      <img src={voices} width="1536" height="1024" fetchPriority="high" alt="" />
      <svg
        aria-hidden="true"
        viewBox="0 0 1536 1024"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
      >
        <g strokeWidth="4">
          <path d="M525 410c90 0 52 80 130 80M995 410c-85 0-40 80-114 80" />
          <path d="M655 536c-66 0-3 120-106 120M881 536c66 0 3 120 106 120" />
        </g>
        <path
          strokeWidth="11"
          d="M688 506v14m20-27v40m20-59v78m20-101v124m20-94v64m20-113v162m20-125v88m20-61v34m20-24v14"
        />
        <g strokeWidth="4" strokeLinejoin="round" fill="var(--paper)">
          <defs>
            <path id="bubble" d="M-72-48H72a48 48 0 0 1 0 96H-45l-44 26 5-28A48 48 0 0 1-72-48Z" />
          </defs>
          <use href="#bubble" transform="translate(502 100)" />
          <use href="#bubble" transform="translate(1034 100) scale(-1 1)" />
          <use href="#bubble" transform="translate(470 558)" />
          <use href="#bubble" transform="translate(1058 558) scale(-1 1)" />
        </g>
        <g stroke="none" fill="currentColor" fontWeight="600" fontSize="48" textAnchor="middle">
          <text x="502" y="117" lang="mr">
            नमस्कार
          </text>
          <text x="1034" y="117" lang="hi">
            नमस्ते
          </text>
          <text x="470" y="573" lang="kn" fontSize="43">
            ನಮಸ್ಕಾರ
          </text>
          <text x="1058" y="575" lang="bn">
            নমস্কার
          </text>
        </g>
      </svg>
    </div>
  );
}

export function Home({ signedIn }: { signedIn: boolean }) {
  return (
    <main id="home" className="home">
      <section className="hero">
        <div className="intro">
          <h1>
            Every voice
            <br />
            <em>counts.</em>
          </h1>
          <p>Run phone surveys in the language people speak at home.</p>
          <a className="cta" href={signedIn ? "#dashboard" : "#signup"}>
            {signedIn ? "Open dashboard" : "Create a survey"}
          </a>
          <small>No smartphone or internet needed to answer.</small>
        </div>
        <Voices />
      </section>
      <section className="walkthrough" aria-labelledby="how-it-works">
        <div>
          <h2 id="how-it-works">
            How <em>Boli</em> works
          </h2>
          <ol className="steps">
            <li>
              <FileText aria-hidden="true" />
              <h3>Create a survey</h3>
              <p>
                Choose a language and write your questions, or start with the drinking water survey.
              </p>
            </li>
            <li>
              <PhoneCall aria-hidden="true" />
              <h3>Reach people by phone</h3>
              <p>
                Boli’s voice agent calls people who agreed to take part and asks one question at a
                time.
              </p>
            </li>
            <li>
              <ListChecks aria-hidden="true" />
              <h3>Review responses</h3>
              <p>
                Read each answer in the speaker’s own words. A family might live near a pump but
                still wait an hour for water.
              </p>
            </li>
          </ol>
        </div>
        <SurveyExample />
      </section>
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
  const { surveys, calls } = workspace;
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
              Use template
            </button>
          </div>
        )}
        {surveys.map((s) => (
          <button type="button" className="surveyRow" key={s.id} onClick={() => open(s)}>
            <span>{s.title}</span>
            <small>
              {s.language} · {s.questions.length} questions
            </small>
          </button>
        ))}
      </section>
      <section className="sheet history">
        <h2>Recent calls</h2>
        {!workspace.live && <p>Phone calls are off. You can still create and save surveys.</p>}
        {!calls.length && <p>No calls to show.</p>}
        {calls.map((call) => {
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
