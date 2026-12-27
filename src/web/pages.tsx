/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { ArrowRight, ArrowUp, LogOut, UserRound } from "lucide-react";
import { type ComponentProps, useEffect, useState } from "react";
import { HeroFilm } from "./HeroFilm";
import { LanguagePicker, useInterfaceLocale, useTranslation } from "./Language";
import mark from "./mark.webp";
import { SurveyExample } from "./SurveyExample";

export function Brand(props: ComponentProps<"a">) {
  const t = useTranslation();

  return (
    <a {...props} href="#home" className="brand" aria-label={t("Boli home")}>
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
  const t = useTranslation();

  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header data-scrolled={scrolled}>
      <nav aria-label={t("Main")}>
        <Brand />
        <LanguagePicker />
        {user && !home ? (
          <div className="links">
            <a href="#dashboard" aria-current={page === "#dashboard" ? "page" : undefined}>
              {t("Dashboard")}
            </a>
            <a
              href="#account"
              aria-current={page === "#account" ? "page" : undefined}
              aria-label={t("Account")}
            >
              <UserRound aria-hidden="true" />
              <span>{t("Account")}</span>
            </a>
            <button type="button" onClick={logout} aria-label={t("Sign out")} disabled={pending}>
              <LogOut />
              <span>{t("Sign out")}</span>
            </button>
          </div>
        ) : !home && page === "#signup" ? (
          <a className="cta" href="#signin">
            {t("Sign in")}
          </a>
        ) : (
          <a className="cta" href={user ? "#dashboard" : "#signup"}>
            {user ? t("Dashboard") : t("Get started")}
          </a>
        )}
      </nav>
    </header>
  );
}

export function Footer() {
  const t = useTranslation();

  const project = "https://github.com/SnoozeScript/boli";
  return (
    <footer>
      <div className="footer-main">
        <div>
          <Brand />
          <p>{t("Open-source voice surveys")}</p>
        </div>
        <div className="footer-links">
          <a href={project} target="_blank" rel="noreferrer" lang="en" dir="ltr">
            Source code
          </a>
          <a href={`${project}/blob/main/SETUP.md`} target="_blank" rel="noreferrer">
            {t("Setup guide")}
          </a>
          <a href={`${project}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
            AGPL-3.0-or-later
          </a>
          <a href="/THIRD_PARTY_NOTICES.md" lang="en" dir="ltr">
            Third-party notices
          </a>
        </div>
      </div>
      <div className="footer-base">
        <small dir="ltr">© 2026 SnoozeScript</small>
        <a href="https://docs.sarvam.ai/voice-agents/overview" target="_blank" rel="noreferrer">
          {t("Built with Sarvam Voice Agents")}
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
          {t("Back to top")} <ArrowUp aria-hidden="true" />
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
  const t = useTranslation();

  const english = useInterfaceLocale() === "en-IN";
  return (
    <main id="home" className="home">
      <HeroFilm>
        <div className="intro">
          <h1>
            {english ? (
              <>
                Every voice <em>counts.</em>
              </>
            ) : (
              t("Every voice counts.")
            )}
          </h1>
          <p>
            {t("Run phone surveys in the language people speak at home.")}{" "}
            <span>{t("All they need is a basic phone.")}</span>
          </p>
          <a className="cta" href={signedIn ? "#dashboard" : "#signup"}>
            {signedIn ? t("Open dashboard") : t("Create a survey")}
            <ArrowRight aria-hidden="true" />
          </a>
        </div>
        <Voices />
      </HeroFilm>
      <SurveyExample />
    </main>
  );
}
