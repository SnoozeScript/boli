import { useEffect, useRef, useState } from "react";
import type { AssistantReply } from "../assistant";
import { pages, type Screen } from "../assistant-pages";
import type { Form } from "../builder";
import { type AssistantTask, assistantModel, type Directory } from "../model-tasks";
import { Assist } from "./builder/Assist";
import { useNarrow } from "./builder/Panel";
import "./assistant-dock.css";

const empty: Form = { language: "English", fields: [], title: "" };
async function assistantRequest<T>(path: string, signal: AbortSignal, params?: object): Promise<T> {
  const response = await fetch(`/api/workspace/${path}`, {
    method: params ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(params && { "X-Boli-Stream": "1" }),
    },
    body: params && JSON.stringify(params),
    signal,
    redirect: "error",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || result.error) {
    const message = response.ok
      ? "The reply was interrupted. Your message is still here. Try again."
      : `Could not reach Boli (HTTP ${response.status}). Try again.`;
    throw new Error(result?.error || message);
  }
  return result;
}
export default function AssistantDock({
  open,
  form = empty,
  screen,
  apply,
  close,
  initialMode,
}: {
  open: boolean;
  form?: Form;
  screen: Screen;
  apply: (draft: Form) => void;
  close: () => void;
  initialMode?: "draft" | "chat";
}) {
  const [expanded, expand] = useState(false);
  const [directory, setDirectory] = useState<Directory>();
  const [error, setError] = useState(false);
  const [selection, choose] = useState<string>();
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
        .then(setDirectory)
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
  }, [open]);
  const models = directory?.models ?? [];
  const selected = models.find((m) => m.id === selection);
  function route(task: AssistantTask) {
    const model = selected ?? assistantModel(models, task);
    return {
      remote: model ? `${model.model} · ${new URL(model.baseUrl).host}` : directory?.defaultName,
      binding: { modelId: model?.id, taskModel: model?.model, selectedProfile: selected?.id },
    };
  }
  const routes = { auto: route("auto"), chat: route("chat"), draft: route("draft") };
  const modelChoices = models.map((m) => ({ id: m.id, name: m.name }));
  if (
    models.some((m) => m.active || m.tasks?.auto || m.tasks?.chat || m.tasks?.draft) ||
    directory?.defaultName
  )
    modelChoices.unshift({ id: "", name: "Task default" });
  function change(id: string) {
    if (
      window.confirm(
        "Switch models and start a new chat? This clears the current conversation and attachments.",
      )
    )
      choose(id);
  }
  return (
    <dialog
      ref={ref}
      className="assistant-dock"
      data-expanded={expanded}
      aria-label="Assistant"
      onCancel={close}
      onKeyDown={(event) => {
        if (!small && event.key === "Escape" && !event.currentTarget.querySelector(":popover-open"))
          close();
      }}
    >
      {directory ? (
        <Assist
          key={JSON.stringify(routes)}
          open={open}
          expanded={expanded}
          onExpand={small ? undefined : () => expand((v) => !v)}
          initialMode={initialMode}
          form={form}
          routes={routes}
          pageLabel={screen === "Builder" ? undefined : screen}
          suggestions={[...pages[screen].suggestions]}
          modelChoices={modelChoices}
          selectedModel={selected?.id ?? ""}
          onModelChange={change}
          chat={(input, signal) =>
            assistantRequest<AssistantReply>("assist/chat", signal, {
              ...input,
              ...routes[input.mode ?? "auto"].binding,
              page: screen,
            })
          }
          generate={(input, signal) =>
            assistantRequest<Form>("assist", signal, { ...input, ...routes.draft.binding })
          }
          close={close}
          apply={apply}
        />
      ) : (
        <div className="assistant-status">
          <p role="status">
            {error
              ? "Could not load AI settings. Reopen the assistant to retry."
              : "Loading assistant…"}
          </p>
          <button type="button" onClick={close}>
            Close
          </button>
        </div>
      )}
    </dialog>
  );
}
