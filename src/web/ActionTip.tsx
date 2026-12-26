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
