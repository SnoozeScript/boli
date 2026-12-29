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

import { AudioLines, Globe2, LogOut, UserRound } from "lucide-react";
import { type ComponentProps, useEffect, useState } from "react";
import { type Form, toForm } from "../builder";
import { type CallingLanguage, callingLanguages, hasCalling } from "../shared";
import { Dropdown } from "./Dropdown";
import { LanguagePicker, languageLabel, useInterfaceLanguage, useTranslation } from "./Language";
import mark from "./mark.webp";
import { GitHubMark, SiteFooter } from "./SiteFooter";

export function Brand(props: ComponentProps<"a">) {
  const t = useTranslation();

  return (
    <a {...props} href="/" className="brand" aria-label={t("Boli home")}>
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
    <header data-scrolled={scrolled} className={home ? "home-header" : undefined}>
      <nav aria-label={t("Main")}>
        <Brand />
        <LanguagePicker />
        {home && (
          <a
            className="nav-github"
            href="https://github.com/SnoozeScript/boli"
            aria-label="Boli on GitHub"
            title="GitHub"
          >
            <GitHubMark />
            <span lang="en">GitHub</span>
          </a>
        )}
        {user && !home ? (
          <div className="links">
            <a href="/dashboard" aria-current={page === "/dashboard" ? "page" : undefined}>
              {t("Dashboard")}
            </a>
            <a
              href="/account"
              aria-current={page === "/account" ? "page" : undefined}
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
        ) : (!user && home) || page === "/signup" ? (
          <a className="cta" href="/signin">
            {t("Sign in")}
          </a>
        ) : (
          <a className="cta" href={user ? "/dashboard" : "/signup"}>
            {user ? t("Dashboard") : t("Get started")}
          </a>
        )}
      </nav>
    </header>
  );
}

export function Footer() {
  return <SiteFooter t={useTranslation()} />;
}

export function Home({ start }: { start: (form: Form, prompt: string) => void }) {
  const t = useTranslation();
  const locale = useInterfaceLanguage();
  const [language, select] = useState<CallingLanguage>(hasCalling(locale) ? locale : "English");
  const [prompt, setPrompt] = useState("");
  const description =
    locale === "English" ? "What survey would you like to generate?" : t("Describe your survey…");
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
            if (prompt.trim())
              start(toForm({ title: "", language, questions: [""] }), prompt.trim());
          }}
        >
          <textarea
            aria-label={description}
            dir="auto"
            rows={2}
            required
            maxLength={1600}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder={description}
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
            <button type="submit" className="cta" disabled={!prompt.trim()}>
              {t("Generate draft")}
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
      <section className="use-cases" aria-labelledby="use-cases-heading">
        <h2 id="use-cases-heading">{t("Use cases")}</h2>
        <div>
          {[
            {
              image: "feedback",
              title: t("Customer feedback"),
              uses: [
                t("Collect ratings after a visit"),
                t("Spot delivery problems"),
                t("Ask how to improve service"),
              ],
            },
            {
              image: "skills",
              title: t("Digital skills"),
              uses: [
                t("Check who has access to a phone"),
                t("Ask what learners want to study"),
                t("Check which skills get used at home"),
              ],
            },
            {
              image: "ngo",
              title: t("NGO follow-ups"),
              uses: [
                t("Confirm families received aid"),
                t("Track paid work after training"),
                t("Ask what support is still needed"),
              ],
            },
          ].map(({ image, title, uses }) => (
            <article key={image}>
              <img
                src={`/use-cases/${image}.webp`}
                width="800"
                height="400"
                loading="lazy"
                alt=""
              />
              <h3>{title}</h3>
              <ul>
                {uses.map((use) => (
                  <li key={use}>{use}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
