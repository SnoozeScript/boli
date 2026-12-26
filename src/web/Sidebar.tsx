import {
  Cpu,
  Files,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquareText,
  PanelLeft,
  PhoneCall,
  Settings2,
  X,
} from "lucide-react";
import {
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Form } from "../builder";
import type { Member } from "./auth";
import { Brand } from "./pages";

const AssistantDock = lazy(() => import("./AssistantDock"));
const Actions = createContext<HTMLDivElement | null>(null);
export function Toolbar({ children }: { children: ReactNode }) {
  const slot = useContext(Actions);
  return slot ? createPortal(children, slot) : children;
}

const items = [
  ["#dashboard", "Dashboard", LayoutDashboard],
  ["#surveys", "Surveys", Files],
  ["#responses", "Responses", MessageSquareText],
  ["#calls", "Call history", PhoneCall],
  ["#models", "AI models", Cpu],
  ["#account", "Account", Settings2],
] as const;

export function Sidebar({
  user,
  page,
  logout,
  onDraft,
  children,
}: {
  user: Member;
  page: string;
  logout: () => void;
  onDraft: (form: Form) => void;
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [assistant, showAssistant] = useState<boolean>();
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const close = () => {
      drawer.current?.close();
      if (location.hash === "#models") showAssistant(false);
    };
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, []);
  const [compact, setCompact] = useState(false);
  const active = page.split("/")[0];
  const screen = items.find(([href]) => href === active)?.[1] ?? "Dashboard";
  const name = user.name || user.email;
  const menu = (
    <div className="rail">
      <div className="row">
        <Brand />
        <button
          type="button"
          className="icon mobile"
          aria-label="Close navigation"
          onClick={() => drawer.current?.close()}
        >
          <X />
        </button>
      </div>
      <nav aria-label="Workspace">
        {items.map(([href, label, Icon]) => (
          <a
            key={href}
            href={href}
            title={label}
            aria-label={label}
            onClick={() => drawer.current?.close()}
            aria-current={active === href ? "page" : undefined}
          >
            <Icon />
            <span>{label}</span>
          </a>
        ))}
      </nav>
      <div className="identity">
        <a href="#account" title={name}>
          <b>{name.slice(0, 1).toUpperCase()}</b>
          <div>
            <strong>{name}</strong>
            <small>{user.email}</small>
          </div>
        </a>
        <button
          type="button"
          className="icon"
          aria-label="Sign out"
          title="Sign out"
          onClick={logout}
        >
          <LogOut />
        </button>
      </div>
    </div>
  );
  return (
    <div className="shell" data-compact={compact}>
      <aside className="desktop">{menu}</aside>
      <dialog ref={drawer} className="drawer" aria-label="Navigation">
        {menu}
      </dialog>
      <div className="surface">
        <div className="app-bar">
          <button
            className="desktop icon"
            type="button"
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!compact}
            onClick={() => setCompact(!compact)}
          >
            <PanelLeft />
          </button>
          <button
            className="mobile icon"
            type="button"
            aria-label="Open navigation"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu />
          </button>
          <div className="breadcrumbs">
            <h1>{screen}</h1>
          </div>
          <div ref={setSlot} className="toolbar-slot" />
          <button
            type="button"
            className="icon assistant-trigger"
            title="Assistant"
            aria-label="Assistant"
            aria-expanded={!!assistant}
            onClick={() => showAssistant((v) => !v)}
          >
            <MessageCircle />
          </button>
        </div>
        <div className="workspace-split">
          <div className="workspace-pane">
            <Actions.Provider value={slot}>{children}</Actions.Provider>
          </div>
          {assistant !== undefined && (
            <Suspense fallback={null}>
              <AssistantDock
                key={page}
                open={assistant}
                screen={screen}
                close={() => showAssistant(false)}
                apply={onDraft}
              />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
}
