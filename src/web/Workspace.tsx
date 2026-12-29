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
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Form } from "../builder";
import type { Call, Survey, Workspace } from "../shared";
import { authClient } from "./auth";
import { CallViewer, historyCallId } from "./CallDetailsPage";
import { CallLoader } from "./CallLoader";
import { Dashboard } from "./Dashboard";
import { CallPreviewNotice } from "./DirectCall";
import { DispatchPanel } from "./DispatchPanel";
import { useTranslation } from "./Language";
import { navigate } from "./navigation";
import { ResponsesPage, responseRoute } from "./ResponsesPage";
import { preloadStudio, Studio, StudioLoader } from "./StudioLoader";
import { VoiceConnection } from "./VoiceConnection";

// Keep data across the sidebar / full-screen editor switch, scoped to the signed-in user.
const Data = createContext<ReturnType<typeof useState<Workspace>> | null>(null);

export function WorkspaceData({ children }: { children: ReactNode }) {
  const state = useState<Workspace>();
  return <Data.Provider value={state}>{children}</Data.Provider>;
}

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
  const t = useTranslation();

  const data = useContext(Data);
  if (!data) throw new Error("Workspace data unavailable.");
  const [workspace, setWorkspace] = data;
  function upsertSurvey(survey: Survey) {
    setWorkspace((current) => {
      if (!current) return current;
      const index = current.surveys.findIndex((item) => item.id === survey.id);
      return {
        ...current,
        surveys: index < 0 ? [survey, ...current.surveys] : current.surveys.with(index, survey),
      };
    });
  }
  const historyFilter = useState("");
  const studio = page.startsWith("/studio");
  const id = page.split("/")[2];
  const existing = workspace?.surveys.find((s) => s.id === id);
  const missingId = studio && id && !existing ? id : undefined;
  const [notFound, setNotFound] = useState<string>();
  const needsData = !studio || !workspace || !!missingId;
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
    [setWorkspace],
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { refetch, data: session } = authClient.useSession();
  const voiceChannel = session?.user.id && `boli:voice:${session.user.id}`;
  const voiceEvents = useRef<BroadcastChannel | null>(null);
  const [voiceChanges, setVoiceChanges] = useState(0);
  const [surveyChanges, setSurveyChanges] = useState(0);
  // Setup links open a separate tab. Refresh calling state without replacing
  // the editor's draft, and never put credentials or agent details on the channel.
  useEffect(() => {
    if (!voiceChannel || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(voiceChannel);
    voiceEvents.current = channel;
    let pending: AbortController | undefined;
    channel.onmessage = async (event) => {
      if (event.data === "survey-list") {
        setSurveyChanges((count) => count + 1);
        return;
      }
      setVoiceChanges((count) => count + 1);
      pending?.abort();
      pending = new AbortController();
      const { signal } = pending;
      try {
        const { live, liveAgent, callPause } = await request<Workspace>("data", undefined, signal);
        if (!signal.aborted)
          setWorkspace((current) => current && { ...current, live, liveAgent, callPause });
      } catch (error) {
        if (!signal.aborted && error instanceof Error) setMessage(error.message);
      }
    };
    return () => {
      pending?.abort();
      voiceEvents.current = null;
      channel.close();
    };
  }, [voiceChannel, setWorkspace]);
  useEffect(() => {
    if (!needsData) return;
    if (studio) preloadStudio();
    const controller = new AbortController();
    request<Workspace>("data", undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setWorkspace(data);
        setNotFound(missingId);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setMessage(e.message);
          void refetch();
        }
      });
    return () => controller.abort();
  }, [needsData, studio, refetch, setWorkspace, missingId, surveyChanges]);
  async function refresh() {
    setBusy(true);
    setMessage("");
    try {
      setWorkspace(await request<Workspace>("data"));
      setNotFound(missingId);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not refresh.");
      await refetch();
    } finally {
      setBusy(false);
    }
  }
  if (!workspace || (missingId && missingId !== notFound)) {
    if (studio && !message) return <StudioLoader />;
    if (!message && page.startsWith("/calls"))
      return (
        <main className="waiting">
          <CallLoader label={t("Loading your workspace…")} />
        </main>
      );
    return (
      <main className="waiting">
        {message ? (
          <>
            <p role="alert">{t(message)}</p>
            <button type="button" onClick={refresh} disabled={busy}>
              {t("Try again")}
            </button>
          </>
        ) : (
          <div className="workspace-loading" role="status">
            {t("Loading your workspace…")}
          </div>
        )}
      </main>
    );
  }
  if (page === "/voice")
    return (
      <VoiceConnection
        request={request}
        changes={voiceChanges}
        refresh={() => {
          void refresh();
          voiceEvents.current?.postMessage("changed");
        }}
      />
    );
  if (page === "/calls/limits")
    return (
      <main className="workspace dispatch-page">
        <a className="return-link" href="/calls">
          ← {t("Call history")}
        </a>
        <h2>{t("Calling limits and opt-outs")}</h2>
        {workspace.liveAgent ? (
          <DispatchPanel
            key={workspace.liveAgent.binding}
            agent={workspace.liveAgent}
            request={request}
            manage
          />
        ) : (
          <CallPreviewNotice callPause={workspace.callPause} />
        )}
      </main>
    );
  const responses = responseRoute(page);
  const callId = historyCallId(page) ?? responses?.callId;
  if (callId)
    return (
      <CallViewer
        key={page}
        id={callId}
        agent={workspace.live ? workspace.liveAgent : undefined}
        fromHistory={!responses}
        surveys={workspace.surveys.concat(workspace.deletedSurveys ?? [])}
        request={request}
        onConfirmed={refresh}
      />
    );
  if (responses)
    return (
      <ResponsesPage
        key={responses.tests ? "/responses/tests" : page}
        {...responses}
        surveys={workspace.surveys.concat(workspace.deletedSurveys ?? [])}
        request={request}
      />
    );
  if (id && !existing)
    return (
      <main className="waiting">
        <p>{t("Survey not found.")}</p>
        <a className="cta" href="/dashboard">
          {t("Return to dashboard")}
        </a>
      </main>
    );
  return (
    <>
      {message && <p role="alert">{t(message)}</p>}
      {!studio ? (
        <Dashboard
          historyFilter={historyFilter}
          page={page}
          key={page}
          workspace={workspace}
          refresh={refresh}
          busy={busy}
          request={request}
          onUpdate={updateCall}
          onSurvey={upsertSurvey}
          onTrashChange={() => {
            voiceEvents.current?.postMessage("survey-list");
            return refresh();
          }}
        />
      ) : (
        <Studio
          request={request}
          assistant={workspace.assistant}
          analysis={workspace.analysis}
          seed={seed}
          onSurvey={upsertSurvey}
          key={page}
          existing={existing}
          rows={workspace.calls
            .filter((c) => c.surveyId === existing?.id && c.answers?.some(Boolean))
            .slice(0, 10)
            .flatMap((c) => (c.answers ? [c.answers] : []))}
          live={workspace.live}
          callPause={workspace.callPause}
          agent={workspace.liveAgent}
          onSave={(survey) => {
            upsertSurvey(survey);
            navigate(`/studio/${survey.id}`, { replace: true });
          }}
          onUpdate={updateCall}
        />
      )}
    </>
  );
}
