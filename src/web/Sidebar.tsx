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

import { Tooltip } from "@base-ui/react/tooltip";
import {
  AudioLines,
  BookOpen,
  ChevronUp,
  Cpu,
  Files,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  PanelLeft,
  PhoneCall,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import {
  createContext,
  lazy,
  type ReactElement,
  type ReactNode,
  Suspense,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { AssistantView } from "../assistant";
import type { Form } from "../builder";
import { ActionTip } from "./ActionTip";
import { ThemePicker } from "./Appearance";
import { useAssistantSession } from "./AssistantSession";
import { AssistantTrigger } from "./AssistantTrigger";
import type { Member } from "./auth";
import { LanguagePicker, useTranslation } from "./Language";
import { Brand } from "./pages";
import { WorkspaceTour } from "./WorkspaceTour";

const AssistantDock = lazy(() => import("./AssistantDock"));
const Actions = createContext<HTMLDivElement | null>(null);
export const SetAssistantView = createContext<((view?: AssistantView) => void) | null>(null);
export const StartSurvey = createContext<((form: Form) => void) | null>(null);
export function Toolbar({ children }: { children: ReactNode }) {
  const slot = useContext(Actions);
  return slot ? createPortal(children, slot) : children;
}

const profileHref = "/account";
const items = [
  ["/dashboard", "Dashboard", LayoutDashboard],
  ["/surveys", "Surveys", Files],
  ["/responses", "Responses", MessageSquareText],
  ["/calls", "Call history", PhoneCall],
  ["/trash", "Trash", Trash2],
  ["/models", "AI models", Cpu],
  ["/voice", "Voice Agents", AudioLines],
] as const;

const CompactRail = createContext<boolean | null>(null);

function RailTooltip({
  label,
  children,
  disabled,
}: {
  label: string;
  children: ReactElement;
  disabled?: boolean;
}) {
  const compact = useContext(CompactRail);
  if (compact === null) return children;
  return (
    <ActionTip label={label} disabled={!compact || disabled} side="right">
      {children}
    </ActionTip>
  );
}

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
  const t = useTranslation();

  const id = useId();
  const compact = useContext(CompactRail);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [animate, setAnimate] = useState(false);
  const name = user.name || user.email;
  function dismiss() {
    menu.current?.hidePopover();
    close();
  }
  return (
    <div className="identity" data-menu-motion={animate}>
      <RailTooltip label={`${t("Account")} · ${name}`} disabled={open}>
        <button
          className="account-trigger"
          type="button"
          popoverTarget={id}
          aria-label={`${t("Account menu for")} ${name}`}
          aria-current={active ? "page" : undefined}
          title={compact || open ? undefined : name}
          onClick={(event) => setAnimate(event.detail > 0)}
        >
          <b className="avatar">{name.slice(0, 1).toUpperCase()}</b>
          <span className="account-details">
            <span className="account-name">{name}</span>
            <ChevronUp />
          </span>
        </button>
      </RailTooltip>
      <div
        id={id}
        ref={menu}
        className="account-menu"
        popover="auto"
        onToggle={(event) => setOpen(event.newState === "open")}
      >
        <strong>{name}</strong>
        <small>{user.email}</small>
        <a href={profileHref} onClick={dismiss}>
          <UserRound />
          {t("Profile")}
        </a>
        <div className="appearance-row">
          {t("Appearance")}
          <ThemePicker />
        </div>
        <LanguagePicker />
        <div className="sign-out">
          <button
            type="button"
            onClick={() => {
              dismiss();
              logout();
            }}
          >
            <LogOut />
            {t("Sign out")}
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
  const t = useTranslation();

  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const { panel: assistant, setPanel: showAssistant } = useAssistantSession();
  const [view, setView] = useState<AssistantView>();
  const [scrolled, setScrolled] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    pane.current?.scrollTo(0, 0);
    drawer.current?.close();
  }, [page]);
  const [{ compact, animate }, setRail] = useState({ compact: false, animate: false });
  const active = page.split("/").slice(0, 2).join("/");
  const selection = useRef<{ href: string; top: number } | null>(null);
  const desktop = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const from = selection.current;
    selection.current = null;
    if (!from || from.href !== active) return;
    const marker = desktop.current?.querySelector(".rail-selection");
    if (!marker) return;
    const distance = from.top - marker.getBoundingClientRect().top;
    if (distance)
      marker.animate([{ transform: `translateY(${distance}px)` }, { transform: "translateY(0)" }], {
        duration: 200,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      });
  }, [active]);
  const screen =
    active === profileHref
      ? "Account"
      : (items.find(([href]) => href === active)?.[1] ?? "Dashboard");
  const menu = (mobile: boolean) => (
    <div className="rail">
      <div className="row">
        <RailTooltip label={t("Boli home")}>
          <Brand />
        </RailTooltip>
        <button
          type="button"
          className="icon mobile"
          aria-label={t("Close navigation")}
          onClick={() => drawer.current?.close()}
        >
          <X />
        </button>
      </div>
      <nav aria-label={t("Workspace")}>
        {items.map(([href, label, Icon]) => (
          <RailTooltip key={href} label={t(label)}>
            <a
              href={href}
              aria-label={t(label)}
              onClick={(event) => {
                drawer.current?.close();
                selection.current = null;
                if (
                  !event.detail ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey ||
                  active === href ||
                  !desktop.current?.contains(event.currentTarget) ||
                  matchMedia("(prefers-reduced-motion: reduce)").matches
                )
                  return;
                // Sample the moving pill so a second click continues from its current position.
                const marker = desktop.current.querySelector(".rail-selection");
                if (marker) selection.current = { href, top: marker.getBoundingClientRect().top };
              }}
              aria-current={active === href ? "page" : undefined}
            >
              {active === href && <i aria-hidden="true" className="rail-selection" />}
              <Icon />
              <span>{t(label)}</span>
            </a>
          </RailTooltip>
        ))}
        <RailTooltip label="Docs">
          <a href="/docs/" target="_blank" rel="noreferrer" aria-label="Docs">
            <BookOpen />
            <span>Docs</span>
          </a>
        </RailTooltip>
      </nav>
      <WorkspaceTour auto={!assistant} key={page} compact={!mobile && compact} />
      <AccountMenu
        user={user}
        active={active === profileHref}
        close={() => drawer.current?.close()}
        logout={logout}
      />
    </div>
  );
  return (
    <div className="shell" data-compact={compact} data-rail-motion={animate}>
      <aside ref={desktop} className="desktop">
        <CompactRail.Provider value={compact}>
          <Tooltip.Provider delay={250}>{menu(false)}</Tooltip.Provider>
        </CompactRail.Provider>
      </aside>
      <dialog ref={drawer} className="drawer" aria-label={t("Navigation")}>
        {menu(true)}
      </dialog>
      <div className="workspace-split">
        <div className="surface">
          <div className="app-bar" data-scrolled={scrolled}>
            <button
              className="desktop icon"
              type="button"
              title={
                compact
                  ? t("Sidebar collapsed · Expand sidebar")
                  : t("Sidebar expanded · Collapse sidebar")
              }
              aria-label={compact ? t("Expand sidebar") : t("Collapse sidebar")}
              aria-expanded={!compact}
              onClick={(event) => setRail({ compact: !compact, animate: event.detail > 0 })}
            >
              <PanelLeft className="rail-toggle" aria-hidden="true">
                <path className="rail-fill" d="M4 4h5v16H4z" fill="currentColor" stroke="none" />
                <path className="rail-arrow" d="m16.5 9-3 3 3 3" />
              </PanelLeft>
            </button>
            <button
              className="mobile icon"
              type="button"
              aria-label={t("Open navigation")}
              onClick={() => drawer.current?.showModal()}
            >
              <Menu />
            </button>
            <div className="breadcrumbs">
              <h1>{t(screen === "Account" ? "Profile" : screen)}</h1>
            </div>
            <div ref={setSlot} className="toolbar-slot" />
            <AssistantTrigger
              expanded={!!assistant}
              onClick={() => showAssistant((v) => (v ? false : "auto"))}
            />
          </div>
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
  );
}
