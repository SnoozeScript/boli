import "./chat-history.css";
import { History, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ChatSummary } from "../assistant-history";

type Page = { items: ChatSummary[]; more: boolean };

export function ChatHistory({
  active,
  select,
  disabled,
}: {
  active?: string;
  select: (id?: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  const popup = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Page>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  async function load(n: number, remove?: string) {
    job.current?.abort();
    const controller = new AbortController();
    job.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setError("");
    try {
      if (remove) {
        const deleted = await fetch(`/api/workspace/threads/${remove}`, {
          method: "DELETE",
          signal,
          redirect: "error",
        });
        if (!deleted.ok) throw new Error();
        if (remove === active) {
          popup.current?.hidePopover();
          select();
          return;
        }
      }
      const response = await fetch(`/api/workspace/threads?page=${n}`, {
        signal,
        redirect: "error",
      });
      if (!response.ok) throw new Error();
      const data = (await response.json()) as Page;
      if (signal.aborted) return;
      setResult(data);
      setPage(n);
    } catch {
      if (!signal.aborted) setError("Could not update chat history. Try again.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="icon sa-history-button"
        aria-label="Chat history"
        title="Chat history"
        disabled={disabled}
        popoverTarget={id}
      >
        <History />
      </button>
      <div
        id={id}
        ref={popup}
        popover="auto"
        className="sa-history"
        onToggle={(e) => {
          if (e.newState === "open") void load(1);
        }}
      >
        <b>Chat history</b>
        {error && <p role="alert">{error}</p>}
        {busy && <small role="status">Loading chats…</small>}
        {result && !busy && !result.items.length && <p>No saved chats yet.</p>}
        {result?.items.map((item) => (
          <div key={item.id} className="sa-history-row">
            <button
              type="button"
              disabled={busy}
              aria-current={item.id === active ? "true" : undefined}
              onClick={() => {
                popup.current?.hidePopover();
                select(item.id);
              }}
            >
              <span>{item.title}</span>
              <small>
                {new Date(item.updatedAt).toLocaleDateString()} · {item.target.model}
              </small>
            </button>
            <button
              type="button"
              className="icon"
              disabled={busy}
              aria-label={`Delete chat ${item.title}`}
              title="Delete chat"
              onClick={() => {
                if (window.confirm("Delete this chat and its saved messages?"))
                  void load(1, item.id);
              }}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <div className="sa-row">
          {page > 1 && (
            <button
              type="button"
              className="plain"
              disabled={busy}
              onClick={() => void load(page - 1)}
            >
              Newer
            </button>
          )}
          {result?.more && (
            <button
              type="button"
              className="plain"
              disabled={busy}
              onClick={() => void load(page + 1)}
            >
              Older
            </button>
          )}
        </div>
      </div>
    </>
  );
}
