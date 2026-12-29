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

import { LanguageProvider, useTranslation } from "./Language";
import { listenForNavigation, navigate, normalizeLocation } from "./navigation";
import "./fonts";
import { loadLanguage, original, preferredLanguage } from "./catalog";
import "./style.css";
import "./language.css";
import "./home.css";
import "./workspace.css";
import "./overview.css";
import "./profile.css";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Form } from "../builder";
import { AppearanceProvider } from "./Appearance";
import { AssistantSession } from "./AssistantSession";
import { Account, authClient, Login } from "./auth";
import { historyCallId } from "./CallDetailsPage";
import { CallLoader } from "./CallLoader";
import { ModelsPage } from "./Models";
import { Footer, Header, Home } from "./pages";
import { responseRoute } from "./ResponsesPage";
import { Sidebar } from "./Sidebar";
import { StudioLoader } from "./StudioLoader";
import { WorkspaceData, WorkspacePage } from "./Workspace";

import { TourOwner } from "./WorkspaceTour";

type SurveyStart = { form: Form; prompt?: string };

function App() {
  const t = useTranslation();

  const [seed, setSeed] = useState<SurveyStart & { owner: string }>();
  // Keep the visitor's prompt in memory only while they authenticate.
  const pendingSurvey = useRef<SurveyStart | undefined>(undefined);
  const [page, setPage] = useState(location.pathname);
  const returnToVoice = useRef(page === "/voice");
  const { data, isPending, error, refetch } = authClient.useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const user = data?.user;
  const studio = page === "/studio" || page.startsWith("/studio/");
  const authPage = page === "/signin" || page === "/signup";
  const home =
    !authPage &&
    page !== "/dashboard" &&
    page !== "/surveys" &&
    page !== "/trash" &&
    page !== "/calls" &&
    page !== "/calls/limits" &&
    !historyCallId(page) &&
    !responseRoute(page) &&
    page !== "/account" &&
    page !== "/models" &&
    page !== "/voice" &&
    !studio;
  useEffect(
    () =>
      listenForNavigation((path) => {
        if (path !== "/studio") setSeed(undefined);
        // Keep a guide link's destination while switching between sign-in and sign-up.
        if (path !== "/signin" && path !== "/signup") {
          pendingSurvey.current = undefined;
          returnToVoice.current = path === "/voice";
        }
        setPage(path);
        setLogoutError("");
        window.scrollTo(0, 0);
      }),
    [],
  );
  useEffect(() => {
    if (!user || !authPage) return;
    if (pendingSurvey.current) {
      setSeed({ owner: user.id, ...pendingSurvey.current });
      navigate("/studio", { replace: true });
    } else {
      navigate(returnToVoice.current ? "/voice" : "/dashboard", { replace: true });
    }
  }, [user, authPage]);
  async function logout() {
    setSigningOut(true);
    setLogoutError("");
    try {
      const result = await authClient.signOut();
      if (result.error) throw result.error;
      navigate("/", { replace: true });
    } catch {
      setLogoutError("Unable to sign out. Check your connection and try again.");
    } finally {
      setSigningOut(false);
    }
  }
  function startSurvey(form: Form, prompt?: string) {
    if (!user) {
      pendingSurvey.current = { form, prompt };
      navigate("/signup");
      return;
    }
    setSeed({ owner: user.id, form, prompt });
    navigate("/studio");
  }

  function content() {
    if (home) return <Home start={startSurvey} />;
    if ((isPending && !user) || signingOut || (user && authPage))
      return (
        <main className="waiting">
          {page.startsWith("/calls") ? <CallLoader /> : t("Loading…")}
        </main>
      );
    if (error && !user && error.status !== 401)
      return (
        <main className="waiting">
          <p role="alert">{t("Could not load your session.")}</p>
          <button type="button" onClick={() => refetch()}>
            {t("Try again")}
          </button>
        </main>
      );
    if (!user) return <Login key={page} signup={page === "/signup"} />;
    if (page === "/account") return <Account key={user.id} user={user} />;
    if (page === "/models") return <ModelsPage key={user.id} />;
    return (
      <WorkspacePage
        key={user.id}
        page={page}
        seed={seed?.owner === user.id ? seed.form : undefined}
      />
    );
  }
  if (studio && isPending && !user)
    return (
      <div className="shell studio-page">
        <StudioLoader />
      </div>
    );
  if (user && !home && !authPage)
    return (
      <AssistantSession
        key={user.id}
        owner={user.id}
        initialPrompt={seed?.owner === user.id ? seed.prompt : undefined}
      >
        <TourOwner.Provider value={user.id}>
          <WorkspaceData>
            {studio ? (
              <div className="shell studio-page">{content()}</div>
            ) : (
              <Sidebar key={user.id} onDraft={startSurvey} user={user} page={page} logout={logout}>
                {logoutError && <p role="alert">{t(logoutError)}</p>}
                {content()}
              </Sidebar>
            )}
          </WorkspaceData>
        </TourOwner.Provider>
      </AssistantSession>
    );
  if (!home && (!error || error.status === 401)) return content();
  return (
    <>
      <Header
        page={page}
        user={user?.name || user?.email}
        home={home}
        pending={signingOut}
        logout={logout}
      />
      {logoutError && <p role="alert">{t(logoutError)}</p>}
      {content()}
      <Footer />
    </>
  );
}
const root = document.getElementById("root");
if (root) {
  normalizeLocation();
  const initial = await loadLanguage(preferredLanguage()).catch(() => original);
  createRoot(root).render(
    <AppearanceProvider>
      <LanguageProvider initial={initial}>
        <App />
      </LanguageProvider>
    </AppearanceProvider>,
  );
}
