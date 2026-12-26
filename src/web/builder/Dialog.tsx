import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { ActionButton, TipContainer } from "../ActionTip";
import { useTranslation } from "../Language";
export function Dialog({
  title,
  close,
  pending = false,
  children,
}: {
  title: string;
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
