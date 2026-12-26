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
function createSession(owner: string) {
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
  return {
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

export function AssistantSession({ owner, children }: { owner: string; children: ReactNode }) {
  const [session] = useState(() => createSession(owner));
  const [panel, setPanel] = useState<Panel>();
  return <Session.Provider value={{ panel, setPanel, session }}>{children}</Session.Provider>;
}
export function useAssistantSession() {
  const value = useContext(Session);
  if (!value) throw new Error("Assistant session unavailable.");
  return value;
}
