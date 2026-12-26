import {
  ChevronUp,
  Cpu,
  Files,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquareText,
  PanelLeft,
  PhoneCall,
  UserRound,
  X,
} from "lucide-react";
import {
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { AssistantView } from "../assistant";
import type { Form } from "../builder";
import { ThemePicker } from "./Appearance";
import { useAssistantSession } from "./AssistantSession";
import type { Member } from "./auth";
import { Brand } from "./pages";

const AssistantDock = lazy(() => import("./AssistantDock"));
const Actions = createContext<HTMLDivElement | null>(null);
export const SetAssistantView = createContext<((view?: AssistantView) => void) | null>(null);
export const StartSurvey = createContext<((form: Form) => void) | null>(null);
export function Toolbar({ children }: { children: ReactNode }) {
  const slot = useContext(Actions);
  return slot ? createPortal(children, slot) : children;
}

const profileHref = "#account";
const items = [
  ["#dashboard", "Dashboard", LayoutDashboard],
  ["#surveys", "Surveys", Files],
  ["#responses", "Responses", MessageSquareText],
  ["#calls", "Call history", PhoneCall],
  ["#models", "AI models", Cpu],
] as const;

function AccountMenu({
  user,
  active,
  close,
  logout,
}: {
  user: Member;
  active: boolean;
  close: () => void;
  logout: () => void;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const name = user.name || user.email;
  function dismiss() {
    menu.current?.hidePopover();
    close();
  }
  return (
    <div className="identity">
      <button
        className="account-trigger"
        type="button"
        popoverTarget={id}
        aria-label={`Account menu for ${name}`}
        aria-current={active ? "page" : undefined}
        title={name}
      >
        <b className="avatar">{name.slice(0, 1).toUpperCase()}</b>
        <span>{name}</span>
        <ChevronUp />
      </button>
      <div id={id} ref={menu} className="account-menu" popover="auto">
        <strong>{name}</strong>
        <small>{user.email}</small>
        <a href={profileHref} onClick={dismiss}>
          <UserRound />
          Profile
        </a>
        <div className="appearance-row">
          Appearance
          <ThemePicker />
        </div>
        <div className="sign-out">
          <button
            type="button"
            onClick={() => {
              dismiss();
              logout();
            }}
          >
            <LogOut />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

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
  const { panel: assistant, setPanel: showAssistant } = useAssistantSession();
  const [view, setView] = useState<AssistantView>();
  const [scrolled, setScrolled] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const onNavigate = () => {
      pane.current?.scrollTo(0, 0);
      drawer.current?.close();
    };
    window.addEventListener("hashchange", onNavigate);
    return () => window.removeEventListener("hashchange", onNavigate);
  }, []);
  const [compact, setCompact] = useState(false);
  const active = page.split("/")[0];
  const screen =
    active === profileHref
      ? "Account"
      : (items.find(([href]) => href === active)?.[1] ?? "Dashboard");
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
      <AccountMenu
        user={user}
        active={active === profileHref}
        close={() => drawer.current?.close()}
        logout={logout}
      />
    </div>
  );
  return (
    <div className="shell" data-compact={compact}>
      <aside className="desktop">{menu}</aside>
      <dialog ref={drawer} className="drawer" aria-label="Navigation">
        {menu}
      </dialog>
      <div className="surface">
        <div className="app-bar" data-scrolled={scrolled}>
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
            <h1>{screen === "Account" ? "Profile" : screen}</h1>
          </div>
          <div ref={setSlot} className="toolbar-slot" />
          <button
            type="button"
            className="icon assistant-trigger"
            title="Assistant"
            aria-label="Assistant"
            aria-expanded={!!assistant}
            onClick={() => showAssistant((v) => (v ? false : "auto"))}
          >
            <MessageCircle />
          </button>
        </div>
        <div className="workspace-split">
          <div
            className="workspace-pane"
            ref={pane}
            onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
          >
            <StartSurvey.Provider value={onDraft}>
              <SetAssistantView.Provider value={setView}>
                <Actions.Provider value={slot}>{children}</Actions.Provider>
              </SetAssistantView.Provider>
            </StartSurvey.Provider>
          </div>
          {assistant !== undefined && (
            <Suspense fallback={null}>
              <AssistantDock
                key={page}
                open={!!assistant}
                screen={screen}
                view={view?.page === screen ? view : undefined}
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
