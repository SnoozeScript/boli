// SPDX-License-Identifier: AGPL-3.0-or-later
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
          <a className="footer-github" href={repo} lang="en" dir="ltr">
            {/* GitHub Octicons mark-github-16. MIT license in docs/octicons-LICENSE. */}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              fill="currentColor"
              viewBox="0 0 16 16"
            >
              <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
            </svg>
            GitHub
          </a>
        </div>
        <div className="footer-group">
          <strong>{signedIn ? t("Account") : t("Get started")}</strong>
          {signedIn ? (
            <>
              <a href="#dashboard">{t("Dashboard")}</a>
              <a href="#studio">{t("New survey")}</a>
              <a href="#account">{t("Account")}</a>
            </>
          ) : (
            <>
              <a href={`${app}#signup`}>{t("Create account")}</a>
              <a href={`${app}#signin`}>{t("Sign in")}</a>
            </>
          )}
          {docs ? (
            <a href="#walkthrough">Watch demo</a>
          ) : (
            <button type="button" onClick={playDemo} aria-controls="product-video">
              {t("Watch demo")}
            </button>
          )}
        </div>
        <div className="footer-group">
          <strong>{t("Tools")}</strong>
          <a href={signedIn ? "#models" : `${guide}#models`}>{t("AI models")}</a>
          <a href={`${guide}#languages`}>{t("Add languages")}</a>
          <a href={signedIn ? "#voice" : `${guide}#voice`}>{t("Voice Agents")}</a>
          <a href={signedIn ? "#responses" : `${guide}#results`}>{t("Responses")}</a>
        </div>
        <div className="footer-group">
          <strong>{t("Resources")}</strong>
          <a href={docs ? "#start" : "/docs/"}>{t("Setup guide")}</a>
          <a href={`${guide}#help`}>{t("Troubleshooting")}</a>
          <a href={`${repo}/issues`}>{t("Report an issue")}</a>
        </div>
      </div>
      <div className="footer-base">
        <a href="https://www.sarvam.ai/year-end-hackathon#tracks" lang="en" dir="ltr">
          Sarvam Year-End Hackathon · Open Initiative
        </a>
        <a href="/THIRD_PARTY_NOTICES.md" lang="en" dir="ltr">
          Third-party notices
        </a>
      </div>
    </footer>
  );
}
