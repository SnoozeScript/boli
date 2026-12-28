// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  BookOpen,
  CircleHelp,
  CirclePlay,
  CodeXml,
  FileText,
  Languages,
  LayoutDashboard,
  LogIn,
  MessageSquareWarning,
  Mic,
  PlusCircle,
  Sparkles,
  TableProperties,
  UserPlus,
  UserRound,
} from "lucide-react";

type Props = {
  docs?: boolean;
  signedIn?: boolean;
  t?: (key: string) => string;
};

function playDemo() {
  const video = document.querySelector<HTMLVideoElement>("#product-video");
  if (!video) return;
  video.focus({ preventScroll: true });
  video.scrollIntoView({ block: "center" });
  void video.play().catch(() => {
    // The player remains focused so visitors can use its native controls.
  });
}

export function SiteFooter({ docs = false, signedIn = false, t = (key) => key }: Props) {
  const app = docs ? "/" : "";
  const guide = docs ? "" : "/docs/";
  const repo = "https://github.com/SnoozeScript/boli";
  return (
    <footer className="site-footer">
      <div className="footer-grid">
        <div className="footer-intro">
          <a
            href={`${app}#home`}
            className="footer-logo"
            aria-label={t("Boli home")}
            lang="en"
            dir="ltr"
          >
            <img src="/favicon.svg" width="36" height="36" alt="" loading="lazy" /> Boli
          </a>
          <p>{t("Surveys you can answer by phone.")}</p>
        </div>
        <div className="footer-group">
          <strong>{signedIn ? t("Account") : t("Get started")}</strong>
          {signedIn ? (
            <>
              <a href="#dashboard">
                <LayoutDashboard />
                {t("Dashboard")}
              </a>
              <a href="#studio">
                <PlusCircle />
                {t("New survey")}
              </a>
              <a href="#account">
                <UserRound />
                {t("Account")}
              </a>
            </>
          ) : (
            <>
              <a href={`${app}#signup`}>
                <UserPlus />
                {t("Create account")}
              </a>
              <a href={`${app}#signin`}>
                <LogIn />
                {t("Sign in")}
              </a>
            </>
          )}
          {docs ? (
            <a href="#walkthrough">
              <CirclePlay />
              Watch demo
            </a>
          ) : (
            <button type="button" onClick={playDemo} aria-controls="product-video">
              <CirclePlay />
              {t("Watch demo")}
            </button>
          )}
        </div>
        <div className="footer-group">
          <strong>{t("Tools")}</strong>
          <a href={signedIn ? "#models" : `${guide}#models`}>
            <Sparkles />
            {t("AI models")}
          </a>
          <a href={`${guide}#languages`}>
            <Languages />
            {t("Add languages")}
          </a>
          <a href={signedIn ? "#voice" : `${guide}#voice`}>
            <Mic />
            {t("Voice Agents")}
          </a>
          <a href={signedIn ? "#responses" : `${guide}#results`}>
            <TableProperties />
            {t("Responses")}
          </a>
        </div>
        <div className="footer-group">
          <strong>{t("Resources")}</strong>
          <a href={docs ? "#start" : "/docs/"}>
            <BookOpen />
            {t("Setup guide")}
          </a>
          <a href={`${guide}#help`}>
            <CircleHelp />
            {t("Troubleshooting")}
          </a>
          <a href={repo} lang="en" dir="ltr">
            <CodeXml />
            GitHub
          </a>
          <a href={`${repo}/issues`}>
            <MessageSquareWarning />
            {t("Report an issue")}
          </a>
        </div>
      </div>
      <div className="footer-base">
        <a href="https://www.sarvam.ai/year-end-hackathon#tracks" lang="en" dir="ltr">
          Sarvam Year-End Hackathon · Open Initiative
        </a>
        <a href="/THIRD_PARTY_NOTICES.md" lang="en" dir="ltr">
          <FileText />
          Third-party notices
        </a>
      </div>
    </footer>
  );
}
