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
  type ComponentProps,
  createContext,
  type ReactElement,
  type RefObject,
  useContext,
} from "react";

// Native dialogs live above the document's portal layer.
export const TipContainer = createContext<RefObject<HTMLDialogElement | null> | undefined>(
  undefined,
);

export function ActionTip({
  label,
  children,
  disabled,
  side = "bottom",
}: {
  label: string;
  children: ReactElement;
  disabled?: boolean;
  side?: "right" | "bottom" | "top";
}) {
  const container = useContext(TipContainer);
  return (
    <Tooltip.Root disabled={disabled}>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal container={container}>
        <Tooltip.Positioner
          className="rail-tip-position"
          side={side}
          sideOffset={side === "right" ? 18 : 6}
          positionMethod="fixed"
        >
          <Tooltip.Popup className="rail-tip" role="tooltip">
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function ActionButton({ title, ...props }: ComponentProps<"button">) {
  const label = title ?? props["aria-label"];
  const button = <button type="button" {...props} />;
  return label ? <ActionTip label={label}>{button}</ActionTip> : button;
}
