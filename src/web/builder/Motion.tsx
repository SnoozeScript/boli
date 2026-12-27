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
import { type ReactNode, useLayoutEffect, useRef } from "react";

export function StudioFrame({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delay={250}>
      <main
        className="workspace studio"
        onPointerDownCapture={(event) => {
          delete event.currentTarget.dataset.keyboard;
        }}
        onKeyDownCapture={(event) => {
          const { dataset } = event.currentTarget;
          if (!dataset.keyboard) dataset.keyboard = "true";
        }}
      >
        {children}
      </main>
    </Tooltip.Provider>
  );
}

// Measure the actual buttons so translated labels and icon-only modes share one indicator.
export function SlidingTabs({
  className,
  value,
  children,
}: {
  className: "mode-switch" | "panel-tabs";
  value: string | boolean;
  children: ReactNode;
}) {
  const group = useRef<HTMLDivElement>(null);
  const previous = useRef(value);
  useLayoutEffect(() => {
    const element = group.current;
    const indicator = element?.querySelector<HTMLElement>(".tab-indicator");
    const active = element?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!element || !indicator || !active) return;
    const place = (slide = false) => {
      if (!active.offsetWidth) return;
      const left = active.offsetLeft;
      const right = element.clientWidth - left - active.offsetWidth;
      const bounds = `${left}:${right}`;
      if (indicator.dataset.bounds === bounds) return;
      indicator.dataset.bounds = bounds;
      indicator.dataset.slide = String(slide);
      indicator.style.clipPath = `inset(0 ${right}px 0 ${left}px round 99px)`;
    };
    place(value !== previous.current);
    previous.current = value;
    const observer = new ResizeObserver(() => place());
    observer.observe(element);
    for (const button of element.querySelectorAll("button")) observer.observe(button);
    return () => observer.disconnect();
  }, [value]);
  return (
    <div className={className} ref={group}>
      <i className="tab-indicator" aria-hidden="true" />
      {children}
    </div>
  );
}

// Snapshot only structural edits. Typing and validation shouldn't measure the list.
export function useQuestionMotion() {
  const editor = useRef<HTMLFieldSetElement>(null);
  const before = useRef<Map<string, number> | null>(null);
  const animations = useRef(new WeakMap<Element, Animation>());
  function capture() {
    const root = editor.current;
    if (
      !root ||
      root.closest("[data-keyboard]") ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const top = root.getBoundingClientRect().top;
    before.current = new Map(
      Array.from(root.querySelectorAll(".field-card"), (card) => [
        card.id,
        card.getBoundingClientRect().top - top,
      ]),
    );
  }
  useLayoutEffect(() => {
    const previous = before.current;
    before.current = null;
    const root = editor.current;
    if (!root || !previous) return;
    const top = root.getBoundingClientRect().top;
    const cards = Array.from(root.querySelectorAll(".field-card"));
    for (const card of cards) animations.current.get(card)?.cancel();
    const positions = cards.map((card) => card.getBoundingClientRect().top - top);
    cards.forEach((card, index) => {
      const start = previous.get(card.id);
      const offset = start === undefined ? 6 : start - (positions[index] ?? 0);
      if (!offset) return;
      const animation = card.animate(
        [
          { transform: `translateY(${offset}px)`, opacity: start === undefined ? 0 : 1 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      );
      animations.current.set(card, animation);
    });
  });
  return { editor, capture };
}
