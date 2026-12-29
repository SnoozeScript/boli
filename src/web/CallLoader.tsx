// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "./Language";
import "./call-feedback.css";

export function CallLoader({ label, compact = false }: { label?: string; compact?: boolean }) {
  const t = useTranslation();
  return (
    <div role="status" className="call-loader" data-compact={compact}>
      <span aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      {label ?? t("Loading…")}
    </div>
  );
}
