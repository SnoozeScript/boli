// SPDX-License-Identifier: AGPL-3.0-or-later
import { Popover } from "@base-ui/react/popover";
import { ArrowRight, MessageCircleQuestion, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useInterfaceLanguage, useTranslation } from "./Language";
import { type Guide, guides } from "./tourSteps";
import "./workspace-tour.css";

export const TourOwner = createContext("");
type Tip = { target: HTMLElement; heading: string; message: string };
const seen = new Set<string>();
function visited(key: string) {
  if (seen.has(key)) return true;
  try {
    return !!localStorage.getItem(key);
  } catch {
    return false;
  }
}

export function WorkspaceTour({
  guide = "workspace",
  compact = false,
  auto = false,
}: {
  guide?: Guide;
  compact?: boolean;
  auto?: boolean;
}) {
  const owner = useContext(TourOwner);
  const key = `boli.tour.${owner}.${guide}`;
  const t = useTranslation();
  const english = useInterfaceLanguage() === "English";
  const label = english ? "Take a tour" : t("Explore each step");
  const trigger = useRef<HTMLButtonElement>(null);
  const openedDrawer = useRef<HTMLDialogElement | null>(null);
  const [tips, setTips] = useState<Tip[]>([]);
  const [index, setIndex] = useState(0);
  const tip = tips[index];
  const panel = guide === "test" || guide === "logic" || guide === "tools";
  const start = useCallback(() => {
    const button = trigger.current;
    if (!button) return;
    const drawer = button.closest<HTMLDialogElement>(".drawer");
    const root = button.closest(
      guide === "workspace"
        ? ".shell"
        : guide === "fields"
          ? ".field-sidebar"
          : panel
            ? ".inspector"
            : "dialog, .shell",
    );
    if (!root) return;
    const steps: Tip[] = [];
    for (const [selector, heading, message] of guides[guide]) {
      const scope =
        guide === "workspace" && (selector.startsWith("nav ") || selector === ".account-trigger")
          ? button.closest(".rail")
          : root;
      const target = selector
        .split(", ")
        .map((part) => scope?.querySelector<HTMLElement>(part))
        .find((el) => el?.getClientRects().length && !el.closest("[inert]"));
      if (target) steps.push({ target, heading, message });
    }
    // Finish the navigation menu before revealing controls behind the mobile drawer.
    if (drawer)
      steps.sort((a, b) => Number(drawer.contains(b.target)) - Number(drawer.contains(a.target)));
    if (!steps.length) return;
    setIndex(0);
    setTips(steps);
    seen.add(key);
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* Keep the dismissal in memory. */
    }
  }, [guide, key, panel]);
  const close = useCallback(() => {
    setTips([]);
    openedDrawer.current?.close();
    openedDrawer.current = null;
  }, []);
  useEffect(() => {
    if (!auto || !owner || visited(key)) return;
    const button = trigger.current;
    const shell = button?.closest(".shell");
    if (!button || !shell) return;
    const drawer = button.closest<HTMLDialogElement>(".drawer");
    if (
      guide === "workspace" &&
      !!drawer !== !!shell.querySelector(".app-bar .mobile")?.getClientRects().length
    )
      return;
    function launch() {
      if (!button || !shell || visited(key)) return;
      if (
        guide === "workspace" &&
        shell.querySelector(".workspace-loading, .waiting:not(:has([role=alert]))")
      )
        return;
      if (guide === "flow" && !shell.querySelector(".flow-step")) return;
      if (guide === "workspace" && shell.querySelector("dialog:modal:not(.drawer)")) return;
      if (drawer && !drawer.open) {
        drawer.showModal();
        openedDrawer.current = drawer;
      }
      if (button.getClientRects().length) start();
    }
    let frame = 0;
    function schedule() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        launch();
        if (visited(key)) observer.disconnect();
      });
    }
    const observer = new MutationObserver(schedule);
    observer.observe(shell, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [auto, guide, owner, key, start]);
  useLayoutEffect(() => {
    if (!tip) return;
    const { target } = tip;
    const drawer = trigger.current?.closest<HTMLDialogElement>(".drawer");
    if (drawer) {
      if (drawer.contains(target) && !drawer.open) drawer.showModal();
      if (!drawer.contains(target) && drawer.open) drawer.close();
    }
    // React Flow positions nodes by transforming its own viewport.
    if (!target.closest(".flow-map"))
      target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    target.dataset.touring = "true";
    const observer = new ResizeObserver(() => {
      if (!target.getClientRects().length) close();
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      delete target.dataset.touring;
    };
  }, [tip, close]);
  const last = index === tips.length - 1;
  return (
    <Popover.Root modal open={!!tip} onOpenChange={(open) => (open ? start() : close())}>
      <Popover.Trigger
        ref={trigger}
        className={compact ? "tour-trigger tour-compact" : "tour-trigger"}
        aria-label={label}
        title={compact ? label : undefined}
      >
        <MessageCircleQuestion />
        {!compact && <span>{label}</span>}
      </Popover.Trigger>
      {tip && (
        <Popover.Portal container={tip.target.closest<HTMLElement>("dialog, .shell")}>
          <Popover.Positioner
            className="tour-position"
            positionMethod="fixed"
            anchor={tip.target}
            side={tip.target.closest(".desktop .rail") ? "right" : "bottom"}
            sideOffset={18}
            collisionPadding={12}
            arrowPadding={18}
          >
            <Popover.Popup className="tour-bubble">
              <Popover.Arrow className="tour-arrow" />
              <div aria-live="polite" aria-atomic="true">
                <Popover.Title>{t(tip.heading)}</Popover.Title>
                <Popover.Description dir="auto">{t(tip.message)}</Popover.Description>
              </div>
              <Popover.Close className="icon" aria-label={t("Close")}>
                <X />
              </Popover.Close>
              <div className="tour-actions">
                <small dir="ltr">
                  {index + 1} / {tips.length}
                </small>
                <Popover.Close className="tour-skip">{english ? "Skip" : t("Skip")}</Popover.Close>
                {index > 0 && (
                  <button type="button" onClick={() => setIndex(index - 1)}>
                    {t("Back")}
                  </button>
                )}
                <button
                  className="cta"
                  type="button"
                  onClick={() => (last ? close() : setIndex(index + 1))}
                >
                  {last ? t("Done") : english ? "Next" : t("Continue")}
                  {!last && <ArrowRight />}
                </button>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}
