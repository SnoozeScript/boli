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

import { X } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ActionButton, TipContainer } from "../ActionTip";
import { useTranslation } from "../Language";

export function useNarrow(query: string) {
  const [media] = useState(() => window.matchMedia(query));
  const [matches, set] = useState(media.matches);
  useEffect(() => {
    const change = () => set(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [media]);
  return matches;
}

export function Panel({
  children,
  open = true,
  side,
  narrow,
  close,
  label,
  width,
  resize,
}: {
  children: ReactNode;
  open?: boolean;
  side: "left" | "right";
  narrow: boolean;
  close: () => void;
  label: string;
  width: number;
  resize: (width: number) => void;
}) {
  const t = useTranslation();

  const dialog = useRef<HTMLDialogElement>(null);
  const left = side === "left";
  const min = left ? 190 : 300,
    max = left ? 320 : 466;
  const clamp = (n: number) => resize(Math.min(max, Math.max(min, n)));
  const dock = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(open);
  useLayoutEffect(() => {
    const sheet = narrow ? dialog.current : null;
    if (open) {
      setPresent(true);
      if (sheet && !sheet.open) sheet.showModal();
    } else {
      // Close while still mounted so the browser restores the opening control's focus.
      sheet?.close();
      if (left || !present) return;
      // Release the test inspector after the exit, including canceled transitions.
      const exits = (sheet ?? dock.current)?.getAnimations() ?? [];
      if (!exits.length) {
        setPresent(false);
        return;
      }
      let canceled = false;
      Promise.allSettled(exits.map((animation) => animation.finished)).then(() => {
        if (!canceled) setPresent(false);
      });
      return () => {
        canceled = true;
      };
    }
  }, [open, narrow, left, present]);
  const content = (left || open || present) && (
    <aside aria-label={label} className={left ? "field-sidebar" : "inspector"}>
      {children}
      <ActionButton
        className="icon close-panel"
        type="button"
        aria-label={narrow ? t("Close") : `${t("Hide")} ${label}`}
        title={`${t("Hide")} ${label}`}
        onClick={close}
      >
        <X />
      </ActionButton>
    </aside>
  );
  if (narrow)
    return (
      <dialog
        aria-label={label}
        className={`panel-sheet ${side}`}
        ref={dialog}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <TipContainer.Provider value={dialog}>{content}</TipContainer.Provider>
      </dialog>
    );
  return (
    <div
      ref={dock}
      className={`dock ${side}`}
      style={{ "--dock-width": `${width}px` } as CSSProperties}
      data-open={open}
      inert={!open}
    >
      {content}
      <input
        type="range"
        className="resize-panel"
        aria-label={`${t("Resize")} ${label}`}
        min={min}
        max={max}
        value={width}
        step={1}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            clamp(width + (left === (e.key === "ArrowRight") ? 10 : -10));
          }
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            clamp(Math.round(left ? e.clientX : window.innerWidth - e.clientX));
        }}
        onChange={(e) => {
          if (!e.currentTarget.matches(":active")) clamp(Number(e.target.value));
        }}
      />
    </div>
  );
}
