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

import {
  AudioLines,
  Globe2,
  Languages,
  LogOut,
  Menu,
  MessageSquareText,
  PhoneCall,
  UserRound,
} from "lucide-react";
import { type ComponentProps, useEffect, useState } from "react";
import { type Form, toForm } from "../builder";
import { type CallingLanguage, callingLanguages, hasCalling } from "../shared";
import { Dropdown } from "./Dropdown";
import { LanguagePicker, languageLabel, useInterfaceLanguage, useTranslation } from "./Language";
import mark from "./mark.webp";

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

  const resources = home && (
    <>
      <button
        type="button"
        onClick={() => {
          document.getElementById("home-menu")?.hidePopover();
          const video = document.querySelector<HTMLVideoElement>("#product-video");
          video?.focus({ preventScroll: true });
          video?.scrollIntoView({ block: "center" });
          void video?.play().catch(() => {
            // The native controls remain available if playback is blocked.
          });
        }}
      >
        {t("Watch demo")}
      </button>
      <a href="/docs/">{t("Setup guide")}</a>
      <a href="https://github.com/SnoozeScript/boli" lang="en" dir="ltr">
        GitHub
      </a>
    </>
  );

  return (
    <header data-scrolled={scrolled} className={home ? "home-header" : undefined}>
      <nav aria-label={t("Main")}>
        <Brand />
        {home && <div className="home-links">{resources}</div>}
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
        ) : (!user && home) || page === "#signup" ? (
          <a className="cta" href="#signin">
            {t("Sign in")}
          </a>
        ) : (
          <a className="cta" href={user ? "#dashboard" : "#signup"}>
            {user ? t("Dashboard") : t("Get started")}
          </a>
        )}
        {home && (
          <>
            <button
              type="button"
              className="nav-toggle"
              popoverTarget="home-menu"
              aria-label={t("Navigation")}
            >
              <Menu aria-hidden="true" />
            </button>
            <div id="home-menu" className="home-links" popover="auto">
              {resources}
            </div>
          </>
        )}
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer>
      <div className="footer-base">
        <a href="https://www.sarvam.ai/year-end-hackathon#tracks" lang="en" dir="ltr">
          Sarvam Year-End Hackathon · Open Initiative
        </a>
        <a href="https://github.com/SnoozeScript/boli" lang="en" dir="ltr">
          GitHub
        </a>
        <a href="/THIRD_PARTY_NOTICES.md" lang="en" dir="ltr">
          Third-party notices
        </a>
      </div>
    </footer>
  );
}

export function Home({ start }: { start: (form: Form) => void }) {
  const t = useTranslation();
  const locale = useInterfaceLanguage();
  const [language, select] = useState<CallingLanguage>(hasCalling(locale) ? locale : "English");
  const [question, setQuestion] = useState("");
  return (
    <main id="home" className="home">
      <section className="pitch">
        <a href="https://www.sarvam.ai/products/voice-agents">
          <AudioLines aria-hidden="true" />
          {t("Built with Sarvam Voice Agents")}
        </a>
        <h1>{t("Surveys you can answer by phone.")}</h1>
        <p>
          {t(
            "Boli asks questions in the language people speak at home. They can answer on a basic phone without internet access.",
          )}
        </p>
        <form
          className="start-survey"
          onSubmit={(event) => {
            event.preventDefault();
            start(toForm({ title: "", language, questions: [question.trim()] }));
          }}
        >
          <textarea
            aria-label={t("First survey question")}
            dir="auto"
            rows={2}
            maxLength={400}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={t("What would you like to ask?")}
          />
          <div className="question-tools">
            <div className="question-language">
              <Globe2 aria-hidden="true" />
              <Dropdown
                aria-label={t("Survey language")}
                value={language}
                triggerLabel={t(language)}
                options={callingLanguages.map((l) => ({
                  value: l,
                  label: languageLabel(l, t),
                }))}
                onValueChange={(value) => select(value as CallingLanguage)}
              />
            </div>
            <button type="submit" className="cta">
              {t("Open builder")}
            </button>
          </div>
        </form>
      </section>
      <video
        id="product-video"
        aria-label={t("Watch demo")}
        controls
        playsInline
        preload="none"
        poster="/demo/feedback.webp"
        src="/demo/feedback.mp4"
      >
        <track kind="captions" src="/demo/feedback-hi.vtt" srcLang="hi" label="हिन्दी" />
        <track kind="subtitles" src="/demo/feedback.vtt" srcLang="en" label="English" />
      </video>
      <section className="home-guide" aria-labelledby="guide-heading">
        <h2 id="guide-heading">{t("Setup guide")}</h2>
        <div>
          <a href="/docs/#test">
            <MessageSquareText aria-hidden="true" />
            {t("Test with text")}
          </a>
          <a href="/docs/#languages">
            <Languages aria-hidden="true" />
            {t("Add languages")}
          </a>
          <a href="/docs/#connect">
            <PhoneCall aria-hidden="true" />
            {t("Connect Sarvam Voice Agents")}
          </a>
        </div>
      </section>
    </main>
  );
}
