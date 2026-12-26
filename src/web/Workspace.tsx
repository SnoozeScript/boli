import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { Form } from "../builder";
import type { Call, Workspace } from "../shared";
import { authClient } from "./auth";
import { Dashboard } from "./Dashboard";
import { ResponsesPage, responseRoute } from "./ResponsesPage";

const Studio = lazy(() => import("./builder/Studio"));

async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/workspace/${path}`, {
    signal,
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw Object.assign(
      new Error(result?.error || "Could not load the workspace. Please try again."),
      {
        status: response.status,
      },
    );
  }
  return response.json();
}

export function WorkspacePage({ page, seed }: { page: string; seed?: Form }) {
  const [workspace, setWorkspace] = useState<Workspace>();
  const updateCall = useCallback(
    (call: Call) =>
      setWorkspace((previous) =>
        previous
          ? {
              ...previous,
              calls: [call, ...previous.calls.filter((c) => c.id !== call.id)]
                .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
                .slice(0, 100),
            }
          : previous,
      ),
    [],
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { refetch } = authClient.useSession();
  useEffect(() => {
    const controller = new AbortController();
    request<Workspace>("data", undefined, controller.signal)
      .then(setWorkspace)
      .catch((e) => {
        if (!controller.signal.aborted) {
          setMessage(e.message);
          void refetch();
        }
      });
    return () => controller.abort();
  }, [refetch]);
  async function refresh() {
    setBusy(true);
    setMessage("");
    try {
      setWorkspace(await request<Workspace>("data"));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not refresh.");
      await refetch();
    } finally {
      setBusy(false);
    }
  }
  if (!workspace)
    return (
      <main className="waiting">
        {message ? (
          <>
            <p role="alert">{message}</p>
            <button type="button" onClick={refresh} disabled={busy}>
              Try again
            </button>
          </>
        ) : (
          "Loading your workspace…"
        )}
      </main>
    );
  const responses = responseRoute(page);
  if (responses)
    return (
      <ResponsesPage key={page} {...responses} surveys={workspace.surveys} request={request} />
    );
  const id = page.split("/")[1];
  const existing = workspace.surveys.find((s) => s.id === id);
  if (id && !existing)
    return (
      <main className="waiting">
        <p>Survey not found.</p>
        <a className="cta" href="#dashboard">
          Return to dashboard
        </a>
      </main>
    );
  return (
    <>
      {message && <p role="alert">{message}</p>}
      {!page.startsWith("#studio") ? (
        <Dashboard
          page={page}
          key={page}
          workspace={workspace}
          refresh={refresh}
          busy={busy}
          request={request}
          onUpdate={updateCall}
        />
      ) : (
        <Suspense fallback={<main className="waiting">Loading builder…</main>}>
          <Studio
            request={request}
            assistant={workspace.assistant}
            analysis={workspace.analysis}
            seed={seed}
            onCopy={(survey) =>
              setWorkspace(
                (current) => current && { ...current, surveys: [survey, ...current.surveys] },
              )
            }
            key={page}
            existing={existing}
            rows={workspace.calls
              .filter((c) => c.surveyId === existing?.id && c.answers?.some(Boolean))
              .slice(0, 10)
              .flatMap((c) => (c.answers ? [c.answers] : []))}
            live={workspace.live}
            onSave={(survey) => {
              setWorkspace(
                (current) => current && { ...current, surveys: [survey, ...current.surveys] },
              );
              location.replace(`#studio/${survey.id}`);
            }}
            refresh={refresh}
          />
        </Suspense>
      )}
    </>
  );
}
