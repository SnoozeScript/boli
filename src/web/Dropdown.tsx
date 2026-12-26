import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { useRef } from "react";

type Option = { value: string | number; label: string; disabled?: boolean; group?: string };

type Props = {
  options: Option[];
  value: string | number | undefined;
  onValueChange: (value: string) => void;
  "aria-label"?: string;
  id?: string;
  title?: string;
  triggerLabel?: string;
  className?: string;
  disabled?: boolean;
};

export function Dropdown({
  options,
  value,
  onValueChange,
  triggerLabel,
  className = "",
  disabled,
  ...trigger
}: Props) {
  // Stay inside the top layer when the picker lives in a modal or account popover.
  const container = useRef<HTMLElement | null>(null);
  const items = options.map((option) => ({ ...option, value: String(option.value) }));
  const selected = String(value ?? items[0]?.value ?? "");
  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const group = item.group ?? "";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)?.push(item);
  }
  return (
    <Select.Root
      items={items}
      modal={false}
      disabled={disabled || !items.length}
      value={selected}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <Select.Trigger
        {...trigger}
        className={`dropdown ${className}`}
        data-value={selected}
        ref={(el) => {
          container.current = el?.closest("dialog,[popover],.shell") ?? null;
        }}
      >
        <Select.Value className="dropdown-label">{triggerLabel}</Select.Value>
        <Select.Icon className="dropdown-icon">
          <ChevronDown size={15} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal container={container}>
        <Select.Positioner
          className="dropdown-position"
          alignItemWithTrigger={false}
          align="start"
          sideOffset={5}
          collisionPadding={10}
        >
          <Select.Popup className="dropdown-popup">
            <Select.List className="dropdown-list">
              {Array.from(groups, ([group, entries]) => (
                <Select.Group key={group}>
                  {group && (
                    <Select.GroupLabel className="dropdown-group">{group}</Select.GroupLabel>
                  )}
                  {entries.map((item) => (
                    <Select.Item
                      key={item.value}
                      value={item.value}
                      data-key={item.value}
                      label={item.label}
                      disabled={item.disabled}
                      className="dropdown-option"
                    >
                      <Select.ItemText dir="auto">{item.label}</Select.ItemText>
                      <Select.ItemIndicator>
                        <Check size={16} />
                      </Select.ItemIndicator>
                    </Select.Item>
                  ))}
                </Select.Group>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
