import { ArrowRight, FileText, ListChecks, LogOut, PhoneCall, UserRound } from "lucide-react";
import { useEffect, useState } from "react";

import { HeroFilm } from "./HeroFilm";
import mark from "./mark.webp";
import { SurveyExample } from "./SurveyExample";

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
      <div className="caller">
        <span lang="mr">नमस्कार</span>
      </div>
      <div className="caller">
        <span lang="kn">ನಮಸ್ಕಾರ</span>
      </div>
      <div className="caller">
        <span lang="bn">নমস্কার</span>
      </div>
      <div className="caller">
        <span lang="hi">नमस्ते</span>
      </div>
    </div>
  );
}

export function Home({ signedIn }: { signedIn: boolean }) {
  return (
    <main id="home" className="home">
      <HeroFilm>
        <div className="intro">
          <h1>
            Every voice <em>counts.</em>
          </h1>
          <p>
            Run phone surveys in the language people speak at home.{" "}
            <span>All they need is a basic phone.</span>
          </p>
          <a className="cta" href={signedIn ? "#dashboard" : "#signup"}>
            {signedIn ? "Open dashboard" : "Create a survey"}
            <ArrowRight aria-hidden="true" />
          </a>
        </div>
        <Voices />
      </HeroFilm>
      <section className="walkthrough" aria-labelledby="how-it-works">
        <div>
          <h2 id="how-it-works">
            How <em>Boli</em> works
          </h2>
          <ol className="steps">
            <li>
              <FileText aria-hidden="true" />
              <h3>Create a survey</h3>
              <p>Choose a language and add follow-up questions based on what people say.</p>
            </li>
            <li>
              <PhoneCall aria-hidden="true" />
              <h3>Reach people by phone</h3>
              <p>Boli calls people who agreed to take part and asks one question at a time.</p>
            </li>
            <li>
              <ListChecks aria-hidden="true" />
              <h3>Review responses</h3>
              <p>Read each response and compare answers across calls in your dashboard.</p>
            </li>
          </ol>
        </div>
        <SurveyExample />
      </section>
    </main>
  );
}
