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
import { type ReactNode, useEffect, useRef } from "react";
import { ActionButton, TipContainer } from "../ActionTip";
import { useTranslation } from "../Language";
import type { Guide } from "../tourSteps";
import { WorkspaceTour } from "../WorkspaceTour";
export function Dialog({
  title,
  guide,
  close,
  pending = false,
  children,
}: {
  title: string;
  guide?: Guide;
  close: () => void;
  pending?: boolean;
  children: ReactNode;
}) {
  const t = useTranslation();

  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="builder-dialog"
      onCancel={(e) => {
        if (pending) e.preventDefault();
        else close();
      }}
      aria-labelledby="dialog-heading"
    >
      <TipContainer.Provider value={ref}>
        <div className="row">
          <h2 id="dialog-heading">{title}</h2>
          {guide && (
            <WorkspaceTour
              compact
              guide={guide}
              key={guide}
              auto={!pending && ["schedule", "review", "direct", "choose"].includes(guide)}
            />
          )}
          <ActionButton
            className="icon"
            type="button"
            aria-label={t("Close")}
            disabled={pending}
            onClick={close}
          >
            <X />
          </ActionButton>
        </div>
        {children}
      </TipContainer.Provider>
    </dialog>
  );
}
