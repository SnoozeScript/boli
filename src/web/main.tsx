import { LanguageProvider, useTranslation } from "./Language";
import "./fonts";
import { loadLanguage, original, preferredLanguage } from "./catalog";
import "./style.css";
import "./language.css";
import "./home.css";
import "./workspace.css";
import "./overview.css";
import "./profile.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Form } from "../builder";
import { AppearanceProvider } from "./Appearance";
import { AssistantSession } from "./AssistantSession";
import { Account, authClient, Login } from "./auth";
import { ModelsPage } from "./Models";
import { Footer, Header, Home } from "./pages";
import { responseRoute } from "./ResponsesPage";
import { Sidebar } from "./Sidebar";
import { StudioLoader } from "./StudioLoader";
import { WorkspaceData, WorkspacePage } from "./Workspace";

function App() {
  const t = useTranslation();

  const [seed, setSeed] = useState<{ owner: string; form: Form }>();
  const [page, setPage] = useState(location.hash);
  const { data, isPending, error, refetch } = authClient.useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const user = data?.user;
  const studio = page === "#studio" || page.startsWith("#studio/");
  const authPage = page === "#signin" || page === "#signup";
  const home =
    !authPage &&
    page !== "#dashboard" &&
    page !== "#surveys" &&
    page !== "#calls" &&
    !responseRoute(page) &&
    page !== "#account" &&
    page !== "#models" &&
    !studio;
  useEffect(() => {
    const route = (e: HashChangeEvent) => {
      if (!window.dispatchEvent(new Event("boli:leave", { cancelable: true }))) {
        history.replaceState(null, "", e.oldURL);
        return;
      }
      if (location.hash !== "#studio") setSeed(undefined);
      setPage(location.hash);
      setLogoutError("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);
  useEffect(() => {
    if (user && authPage) location.replace("#dashboard");
  }, [user, authPage]);
  async function logout() {
    setSigningOut(true);
    setLogoutError("");
    try {
      const result = await authClient.signOut();
      if (result.error) throw result.error;
      location.replace("#home");
    } catch {
      setLogoutError("Unable to sign out. Check your connection and try again.");
    } finally {
      setSigningOut(false);
    }
  }
  function content() {
    if (home) return <Home signedIn={!!user} />;
    if ((isPending && !user) || signingOut || (user && authPage))
      return <main className="waiting">{t("Loading…")}</main>;
    if (error && !user && error.status !== 401)
      return (
        <main className="waiting">
          <p role="alert">{t("Could not load your session.")}</p>
          <button type="button" onClick={() => refetch()}>
            {t("Try again")}
          </button>
        </main>
      );
    if (!user) return <Login key={page} signup={page === "#signup"} />;
    if (page === "#account") return <Account key={user.id} user={user} />;
    if (page === "#models") return <ModelsPage key={user.id} />;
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
      <AssistantSession key={user.id} owner={user.id}>
        <WorkspaceData>
          {studio ? (
            <div className="shell studio-page">{content()}</div>
          ) : (
            <Sidebar
              key={user.id}
              onDraft={(form) => {
                setSeed({ owner: user.id, form });
                location.hash = "#studio";
              }}
              user={user}
              page={page}
              logout={logout}
            >
              {logoutError && <p role="alert">{t(logoutError)}</p>}
              {content()}
            </Sidebar>
          )}
        </WorkspaceData>
      </AssistantSession>
    );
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
  const initial = await loadLanguage(preferredLanguage()).catch(() => original);
  createRoot(root).render(
    <AppearanceProvider>
      <LanguageProvider initial={initial}>
        <App />
      </LanguageProvider>
    </AppearanceProvider>,
  );
}
