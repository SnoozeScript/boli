import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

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
  side,
  narrow,
  close,
  label,
  width,
  resize,
}: {
  children: ReactNode;
  side: "left" | "right";
  narrow: boolean;
  close: () => void;
  label: string;
  width: number;
  resize: (width: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const left = side === "left";
  const min = left ? 190 : 300,
    max = left ? 320 : 466;
  const clamp = (n: number) => resize(Math.min(max, Math.max(min, n)));
  useEffect(() => {
    if (!narrow) return;
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, [narrow]);
  const content = (
    <aside aria-label={label} className={left ? "field-sidebar" : "inspector"}>
      {children}
      <button
        className="icon close-panel"
        type="button"
        aria-label={narrow ? "Close" : `Hide ${label}`}
        title={`Hide ${label}`}
        onClick={close}
      >
        <X />
      </button>
    </aside>
  );
  if (narrow)
    return (
      <dialog
        aria-label={label}
        className={`panel-sheet ${side}`}
        ref={dialog}
        onCancel={close}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        {content}
      </dialog>
    );
  return (
    <div className={`dock ${side}`} style={{ width }}>
      {content}
      <input
        type="range"
        className="resize-panel"
        aria-label={`Resize ${label}`}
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
