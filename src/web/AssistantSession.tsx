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
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useContext,
  useState,
} from "react";
import { type Effort, efforts } from "../assistant-history";
import { type AssistantTask, assistantTasks } from "../model-tasks";

type Panel = "auto" | "draft" | false | undefined;
export type Preferences = {
  id?: string;
  selection?: string;
  override?: string;
  mode?: AssistantTask;
  effort?: Effort | null;
};

// Only account-specific pointers live in the browser. Conversation text is
// fetched from the authenticated API whenever the host page changes.
function createSession(owner: string, initialPrompt?: string) {
  const key = `boli.assistant.v1.${owner}`;
  let prefs: Preferences = {};
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "{}");
    const id = (input: unknown) =>
      typeof input === "string" && /^[0-9a-f-]{36}$/i.test(input) ? input : undefined;
    prefs = {
      id: id(value.id),
      selection: id(value.selection),
      override:
        id(value.selection) &&
        typeof value.override === "string" &&
        /^[!-~]{1,180}$/.test(value.override)
          ? value.override
          : undefined,
      effort: value.effort === null || efforts.includes(value.effort) ? value.effort : undefined,
      mode: assistantTasks.includes(value.mode) ? value.mode : undefined,
    };
  } catch {
    /* In-memory selection still works when storage is disabled. */
  }
  // A homepage request starts its own draft without restoring a previous thread.
  if (initialPrompt) prefs = { mode: "draft" };
  return {
    initialPrompt,
    prefs,
    pending: undefined as { screen: string; stop: () => void; settled: Promise<void> } | undefined,
    remember(next: Preferences) {
      this.prefs = next;
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Restricted storage. */
      }
    },
  };
}

const Session = createContext<{
  panel: Panel;
  setPanel: Dispatch<SetStateAction<Panel>>;
  session: ReturnType<typeof createSession>;
} | null>(null);

export function AssistantSession({
  owner,
  children,
  initialPrompt,
}: {
  owner: string;
  children: ReactNode;
  initialPrompt?: string;
}) {
  const [session] = useState(() => createSession(owner, initialPrompt));
  const [panel, setPanel] = useState<Panel>(initialPrompt ? "draft" : undefined);
  return <Session.Provider value={{ panel, setPanel, session }}>{children}</Session.Provider>;
}
export function useAssistantSession() {
  const value = useContext(Session);
  if (!value) throw new Error("Assistant session unavailable.");
  return value;
}
