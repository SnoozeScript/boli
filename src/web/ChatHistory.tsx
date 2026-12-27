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

import { useInterfaceLocale, useTranslation } from "./Language";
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
  const t = useTranslation();
  const uiLocale = useInterfaceLocale();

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
        aria-label={t("Chat history")}
        title={t("Chat history")}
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
        <b>{t("Chat history")}</b>
        {error && <p role="alert">{t(error)}</p>}
        {busy && <small role="status">{t("Loading chats…")}</small>}
        {result && !busy && !result.items.length && <p>{t("No saved chats yet.")}</p>}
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
                {new Date(item.updatedAt).toLocaleDateString(uiLocale)} · {item.target.model}
              </small>
            </button>
            <button
              type="button"
              className="icon"
              disabled={busy}
              aria-label={`${t("Delete chat")} ${item.title}`}
              title={t("Delete chat")}
              onClick={() => {
                if (window.confirm(t("Delete this chat and its saved messages?")))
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
              {t("Newer")}
            </button>
          )}
          {result?.more && (
            <button
              type="button"
              className="plain"
              disabled={busy}
              onClick={() => void load(page + 1)}
            >
              {t("Older")}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
