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

import { useEffect, useRef, useState } from "react";
import type { AssistantReply, AssistantView } from "../assistant";
import {
  type ChatRef,
  type ChatTarget,
  chatTarget,
  type SavedChat,
  sameTarget,
  thinkingLevels,
} from "../assistant-history";
import { pages, type Screen } from "../assistant-pages";
import type { Form } from "../builder";
import type { AssistantTask, Directory } from "../model-tasks";
import { type Preferences, useAssistantSession } from "./AssistantSession";
import { Assist, Thinking } from "./builder/Assist";
import { useNarrow } from "./builder/Panel";
import { useTranslation } from "./Language";
import { readModelResponse } from "./model-response";
import "./assistant-dock.css";

const empty: Form = { language: "English", fields: [], title: "" };
async function assistantRequest<T>(
  path: string,
  signal: AbortSignal,
  params?: object,
  progress?: (name: string) => void,
): Promise<T> {
  const response = await fetch(`/api/workspace/${path}`, {
    method: params ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(params && { "X-Boli-Stream": progress ? "activity" : "1" }),
    },
    body: params && JSON.stringify(params),
    signal,
    redirect: "error",
  });
  const result = await readModelResponse(response, ({ tool }) => {
    if (typeof tool === "string") progress?.(tool);
  }).catch(() => null);
  if (!response.ok || !result || result.error) {
    const message = response.ok
      ? "The reply was interrupted. Your message is still here. Try again."
      : "Could not reach Boli. Try again.";
    throw new Error(result?.error || message);
  }
  return result;
}
export default function AssistantDock({
  open,
  form = empty,
  screen,
  view,
  apply,
  translate,
  close,
  initialMode,
}: {
  open: boolean;
  form?: Form;
  screen: Screen;
  view?: AssistantView;
  translate?: (target: Form["language"]) => void;
  apply: (draft: Form, target?: Form["language"]) => void;
  close: () => void;
  initialMode?: "draft" | "chat";
}) {
  const t = useTranslation();

  const [expanded, expand] = useState(false);
  const [directoryState, setDirectory] = useState<{ generation: number; data: Directory }>();
  const [error, setError] = useState(false);
  const { session } = useAssistantSession();
  const [initialPrompt] = useState(() =>
    screen === "Builder" ? session.initialPrompt : undefined,
  );
  useEffect(() => {
    session.initialPrompt = undefined;
  }, [session]);
  const [generation, reload] = useState(0);
  const directory = directoryState?.generation === generation ? directoryState.data : undefined;
  const [loaded, setLoaded] = useState<
    Preferences & {
      saved?: SavedChat;
      generation: number;
    }
  >();
  const [loadError, setLoadError] = useState("");
  const cursor = useRef<ChatRef | undefined>(undefined);
  const [active, setActive] = useState<string>();
  const [target, setTarget] = useState<ChatTarget>();
  const since = useRef<number | undefined>(undefined);
  useEffect(() => {
    const abort = new AbortController();
    const signal = abort.signal;
    async function restore() {
      await session.pending?.settled;
      if (signal.aborted) return;
      const { id, mode, selection, override, effort } = session.prefs;
      const saved = id ? await assistantRequest<SavedChat>(`threads/${id}`, signal) : undefined;
      if (signal.aborted) return;
      cursor.current = saved ? { id: saved.id, version: saved.version } : undefined;
      since.current = undefined;
      setActive(id);
      setTarget(saved?.target);
      const next = {
        id,
        mode: mode ?? saved?.mode,
        selection: saved ? (saved.selection ?? undefined) : selection,
        override: saved ? (saved.target.override ? saved.target.model : undefined) : override,
        effort: effort === undefined ? saved?.turns.at(-1)?.effort : effort,
      };
      session.remember(next);
      setLoaded({ ...next, saved, generation });
    }
    restore().catch(() => {
      if (!signal.aborted) setLoadError("This chat could not be loaded. Retry or start a new one.");
    });
    return () => abort.abort();
  }, [session, generation]);
  const ref = useRef<HTMLDialogElement>(null);
  const small = useNarrow(screen === "Builder" ? "(max-width: 769px)" : "(max-width: 1120px)");
  useEffect(() => {
    const el = ref.current;
    if (!open) {
      expand(false);
      return;
    }
    if (!el) return;
    if (small) el.showModal();
    else el.show();
    return () => el.close();
  }, [small, open]);
  useEffect(() => {
    if (!open) return;
    setError(false);
    const abort = new AbortController();
    const refresh = () =>
      assistantRequest<Directory>("models", abort.signal)
        .then((data) => {
          if (!abort.signal.aborted) setDirectory({ generation, data });
        })
        .catch(() => {
          if (!abort.signal.aborted) setError(true);
        });
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("boli:models", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("boli:models", refresh);
      abort.abort();
    };
  }, [open, generation]);
  const models = directory?.models ?? [];
  const selection = loaded?.selection;
  function route(task: AssistantTask) {
    const dest = directory && chatTarget(directory, task, selection, loaded?.override);
    return {
      target: dest,
      remote: dest?.endpoint ? `${dest.model} · ${new URL(dest.endpoint).host}` : dest?.model,
      binding: {
        modelId: dest?.profile ?? undefined,
        taskModel: dest?.profile ? dest.model : undefined,
        selectedProfile: selection,
      },
    };
  }
  const routes = { auto: route("auto"), chat: route("chat"), draft: route("draft") };
  const mode =
    loaded?.mode ??
    (initialMode === "draft" && routes.auto.remote ? "auto" : initialMode) ??
    "auto";
  const modelChoices = models.map((m) => ({ id: m.id, name: m.name }));
  const taskDefault = directory && chatTarget(directory, mode);
  if (taskDefault) modelChoices.unshift({ id: "", name: t("Task default") });
  const selected = models.find((m) => m.id === selection);
  const effort =
    loaded?.effort && thinkingLevels(routes[mode].target).includes(loaded.effort)
      ? loaded.effort
      : undefined;
  function loadChat(id?: string) {
    session.remember(
      id
        ? { id }
        : {
            selection: selected?.id,
            override: selected ? loaded?.override : undefined,
            effort,
            mode: session.prefs.mode,
          },
    );
    setLoaded(undefined);
    setLoadError("");
    reload((n) => n + 1);
  }
  function change(id: string, override?: string) {
    const next = { selection: id || undefined, override, mode };
    session.remember(next);
    cursor.current = undefined;
    since.current = undefined;
    setTarget(undefined);
    setActive(undefined);
    setLoaded({ ...next, generation });
  }
  function switchMode(next: AssistantTask, different: boolean) {
    setLoaded((old) => old && { ...old, mode: next, effort: different ? undefined : effort });
    if (different) {
      cursor.current = undefined;
      since.current = undefined;
      setActive(undefined);
      setTarget(undefined);
    }
    session.remember({
      id: cursor.current?.id,
      selection,
      override: loaded?.override,
      mode: next,
      effort: different ? undefined : (effort ?? null),
    });
  }
  function send<T>(
    task: AssistantTask,
    input: object,
    parent: AbortSignal,
    progress?: (name: string) => void,
  ) {
    const route = routes[task];
    if (!route.target || (target && !sameTarget(route.target, target)))
      throw new Error("The selected model changed. Start a new chat.");
    const stop = new AbortController();
    const signal = AbortSignal.any([parent, stop.signal]);
    const current = cursor.current ?? { id: crypto.randomUUID(), version: 0 };
    const promise = assistantRequest<T & { thread: ChatRef }>(
      task === "draft" ? "assist" : "assist/chat",
      signal,
      {
        ...input,
        ...route.binding,
        page: screen,
        thread: { ...current, target: route.target, since: since.current, effort },
      },
      progress,
    ).then((result) => {
      if (!result.thread)
        throw new Error("The server did not confirm the chat was saved. Refresh and try again.");
      if (!signal.aborted) {
        cursor.current = result.thread;
        setTarget(route.target);
        setActive(result.thread.id);
        session.remember({
          id: result.thread.id,
          selection,
          override: loaded?.override,
          mode: task,
          effort,
        });
      }
      return result;
    });
    // A host can unmount on navigation. Its successor waits for this response
    // before hydrating, so an in-flight reply belongs to its original view.
    const done = () => {
      if (session.pending?.settled === settled) session.pending = undefined;
    };
    const settled = promise.then(done, done);
    session.pending = { screen, settled, stop: () => stop.abort() };
    return promise;
  }
  return (
    <dialog
      ref={ref}
      className="assistant-dock"
      data-expanded={expanded}
      aria-label={t("Assistant")}
      onCancel={close}
      onKeyDown={(event) => {
        if (!small && event.key === "Escape" && !event.currentTarget.querySelector(":popover-open"))
          close();
      }}
    >
      {loadError ? (
        <div className="assistant-status">
          <p role="alert">{t(loadError)}</p>
          <button type="button" onClick={() => loadChat(session.prefs.id)}>
            {t("Retry")}
          </button>
          <button type="button" onClick={() => loadChat()}>
            {t("New chat")}
          </button>
          <button type="button" onClick={close}>
            {t("Close")}
          </button>
        </div>
      ) : directory && loaded ? (
        <Assist
          key={loaded.generation}
          saved={loaded.saved}
          activeChat={active}
          loadChat={loadChat}
          locked={
            (!!target && !sameTarget(routes[mode].target, target)) ||
            (!!selection && !models.some((m) => m.id === selection))
          }
          onModeChange={switchMode}
          onBoundary={() => {
            since.current = cursor.current?.version ?? 0;
          }}
          open={open}
          expanded={expanded}
          onExpand={small ? undefined : () => expand((v) => !v)}
          initialMode={mode}
          initialPrompt={generation === 0 ? initialPrompt : undefined}
          form={form}
          view={view}
          routes={routes}
          pageLabel={screen === "Builder" ? undefined : screen}
          suggestions={[...pages[screen].suggestions]}
          modelChoices={modelChoices}
          profiles={models}
          effort={effort}
          onEffortChange={(level) => {
            setLoaded({ ...loaded, effort: level });
            session.remember({ ...session.prefs, effort: level ?? null });
          }}
          selectedModel={selection ?? ""}
          onModelChange={change}
          chat={(input, signal, progress) =>
            send<AssistantReply>(
              input.mode ?? "auto",
              { ...input, messages: input.messages.slice(-1) },
              signal,
              progress,
            )
          }
          generate={async (input, signal) =>
            (
              await send<{ draft: Form }>(
                "draft",
                {
                  ...input,
                  view:
                    view?.page === "Builder"
                      ? { ...view, selectedQuestionId: input.selectedQuestionId }
                      : view,
                },
                signal,
              )
            ).draft
          }
          close={close}
          translate={translate}
          apply={apply}
        />
      ) : (
        <div className="assistant-status">
          {session.pending ? (
            <>
              <Thinking stage={`${t("Finishing reply from")} ${t(session.pending.screen)}…`} />
              <button type="button" onClick={session.pending.stop}>
                {t("Stop")}
              </button>
            </>
          ) : (
            <p role="status">
              {error
                ? t("Could not load AI settings. Reopen the assistant to retry.")
                : t("Loading assistant…")}
            </p>
          )}
          <button type="button" onClick={close}>
            {t("Close")}
          </button>
        </div>
      )}
    </dialog>
  );
}
