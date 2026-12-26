import { FileText, ListChecks, LogOut, PhoneCall, UserRound } from "lucide-react";
import { useEffect, useState } from "react";

import mark from "./mark.webp";
import { SurveyExample } from "./SurveyExample";
import voices from "./voices.webp";

export function Brand() {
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
  page,
  pending,
}: {
  user?: string;
  home: boolean;
  logout: () => void;
  page?: string;
  pending?: boolean;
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
            <a href="#dashboard" aria-current={page === "#dashboard" ? "page" : undefined}>
              Dashboard
            </a>
            <a
              href="#account"
              aria-current={page === "#account" ? "page" : undefined}
              aria-label="Account"
            >
              <UserRound aria-hidden="true" />
              <span>Account</span>
            </a>
            <button type="button" onClick={logout} aria-label="Sign out" disabled={pending}>
              <LogOut />
              <span>Sign out</span>
            </button>
          </div>
        ) : !home && page === "#signup" ? (
          <a className="cta" href="#signin">
            Sign in
          </a>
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
                A women’s self-help group writes three questions to ask members what they want to
                learn and where they can meet.
              </p>
            </li>
            <li>
              <PhoneCall aria-hidden="true" />
              <h3>Reach people by phone</h3>
              <p>
                Boli calls members who agreed to take part. If someone can’t get to town, Boli asks
                what would help her attend.
              </p>
            </li>
            <li>
              <ListChecks aria-hidden="true" />
              <h3>Review responses</h3>
              <p>
                Members’ replies could help the group plan an afternoon class in the village on
                pricing homemade goods.
              </p>
            </li>
          </ol>
        </div>
        <SurveyExample />
      </section>
    </main>
  );
}
