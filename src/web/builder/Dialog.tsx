import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className="builder-dialog" onCancel={close} aria-labelledby="dialog-heading">
      <div className="row">
        <h2 id="dialog-heading">{title}</h2>
        <button className="icon" type="button" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
