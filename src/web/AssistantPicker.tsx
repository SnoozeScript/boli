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

import { useTranslation } from "./Language";
import "./assistant-picker.css";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  type ChatTarget,
  defaultEffort,
  type Effort,
  effortLabel,
  thinkingLevels,
} from "../assistant-history";
import type { ModelCatalog, ModelProfile } from "../model-tasks";

function label(model: string) {
  return model
    .replace(/^deepseekv4\.1-flash-(\d+)$/, "DeepSeek Flash $1")
    .replace(/^sarvam-105b$/, "Sarvam 105B");
}

export function AssistantPicker({
  target,
  remote,
  profiles,
  choices,
  selection,
  choose,
  disabled,
  effort,
  onEffortChange,
  canShare,
  sharing,
  share,
  manage,
}: {
  target?: ChatTarget;
  remote: string;
  profiles: ModelProfile[];
  choices: { id: string; name: string }[];
  selection: string;
  choose: (id: string, override?: string) => boolean;
  disabled: boolean;
  effort?: Effort;
  onEffortChange?: (level?: Effort) => void;
  canShare: boolean;
  sharing: boolean;
  share: (value: boolean) => void;
  manage: ReactNode;
}) {
  const t = useTranslation();

  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const job = useRef<AbortController | null>(null);
  const [browse, setBrowse] = useState<ModelProfile>();
  const [catalog, setCatalog] = useState<ModelCatalog>();
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const active = profiles.find((p) => p.id === target?.profile);
  const levels = thinkingLevels(target);
  const fallback = defaultEffort(target);
  const current = effort ?? fallback;
  const name = label(target?.model || remote.split(" · ")[0] || t("Model"));
  useEffect(() => () => job.current?.abort(), []);
  function back() {
    job.current?.abort();
    setBrowse(undefined);
    setCatalog(undefined);
    setQuery("");
    setError(false);
  }
  async function discover(profile: ModelProfile) {
    back();
    setBrowse(profile);
    const controller = new AbortController();
    job.current = controller;
    const { id, provider, baseUrl } = profile;
    try {
      const response = await fetch("/api/workspace/models/discover", {
        method: "POST",
        signal: controller.signal,
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, provider, baseUrl }),
      });
      if (!response.ok) throw new Error();
      const data = (await response.json()) as ModelCatalog;
      if (!controller.signal.aborted) setCatalog(data);
    } catch {
      if (!controller.signal.aborted) setError(true);
    }
  }
  function pick(profile: string, override?: string) {
    if (choose(profile, override)) menu.current?.hidePopover();
  }
  const results = catalog?.models.filter((value) =>
    value.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <button
        type="button"
        className="sa-picker"
        popoverTarget={id}
        disabled={disabled}
        aria-label={t("Choose model and thinking level")}
        title={[remote, levels.length ? `${t(effortLabel(current))} ${t("thinking")}` : null]
          .filter(Boolean)
          .join(" · ")}
      >
        <span>{name.replace(/^DeepSeek Flash \d+$/, "DeepSeek Flash")}</span>
        {!!levels.length && <small>{t(effortLabel(current))}</small>}
        <ChevronDown aria-hidden="true" />
      </button>
      <div
        ref={menu}
        popover="auto"
        id={id}
        className="sa-settings sa-picker-menu"
        onToggle={(e) => {
          if (e.newState === "closed") back();
        }}
      >
        {browse ? (
          <>
            <button className="sa-option" type="button" onClick={back}>
              <ChevronLeft /> {browse.name}
            </button>
            {error ? (
              <p role="alert">{t("Couldn’t load models from this connection.")}</p>
            ) : !results ? (
              <p role="status">{t("Loading models…")}</p>
            ) : (
              <>
                <input
                  type="search"
                  value={query}
                  aria-label={t("Search models")}
                  placeholder={t("Search models")}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                />
                {!results.length && <p>{t("No matching models.")}</p>}
                {results.map((value) => (
                  <button
                    className="sa-option"
                    type="button"
                    key={value}
                    aria-pressed={value === target?.model}
                    onClick={() =>
                      value === target?.model
                        ? menu.current?.hidePopover()
                        : pick(browse.id, value === browse.model ? undefined : value)
                    }
                  >
                    <span>
                      {label(value)}
                      {catalog?.provisioned?.includes(value) && (
                        <small>{t("Provisioned access")}</small>
                      )}
                    </span>
                    {value === target?.model && <Check />}
                  </button>
                ))}
              </>
            )}
          </>
        ) : (
          <>
            {choices.map((item) => {
              const checked = item.id === selection && !target?.override;
              const profile = profiles.find((p) => p.id === item.id);
              return (
                <button
                  type="button"
                  className="sa-option"
                  key={item.id}
                  aria-pressed={checked}
                  title={profile ? new URL(profile.baseUrl).host : undefined}
                  onClick={() => (checked ? menu.current?.hidePopover() : pick(item.id))}
                >
                  <span>
                    {item.name}
                    {profile && profile.name !== profile.model && (
                      <small>{label(profile.model)}</small>
                    )}
                  </span>
                  {checked && <Check />}
                </button>
              );
            })}
            {active && (
              <button type="button" className="sa-option" onClick={() => void discover(active)}>
                <span>{target?.override ? name : t("Browse models")}</span>
                <ChevronRight />
              </button>
            )}
            {!!levels.length && onEffortChange && (
              <fieldset className="sa-effort">
                <legend>{t("Thinking")}</legend>
                {(!fallback ? [undefined, ...levels] : levels).map((level) => (
                  <button
                    type="button"
                    key={level ?? "default"}
                    aria-pressed={current === level}
                    onClick={() => {
                      onEffortChange(level);
                      menu.current?.hidePopover();
                    }}
                  >
                    {t(effortLabel(level))}
                  </button>
                ))}
              </fieldset>
            )}
            <details className="sa-access">
              <summary>{t("Data access")}</summary>
              <p>{remote}</p>
              {canShare && (
                <label className="sa-permission">
                  <input
                    type="checkbox"
                    checked={sharing}
                    onChange={(e) => share(e.target.checked)}
                  />
                  {t("Include individual answers")}
                </label>
              )}
              <p>{t("Messages and replies are saved in Chat history.")}</p>
            </details>
            {manage}
          </>
        )}
      </div>
    </>
  );
}
