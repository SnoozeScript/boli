// SPDX-License-Identifier: AGPL-3.0-or-later
import { type RetrySettings, retryIntervals } from "../retries";
import { Dropdown } from "./Dropdown";
import "./retry.css";

export function RetryOptions({
  value,
  change,
  disabled,
}: {
  value: RetrySettings;
  change: (value: RetrySettings) => void;
  disabled: boolean;
}) {
  return (
    <div className="retry-options">
      <label>
        Max retries
        <Dropdown
          aria-label="Max retries"
          disabled={disabled}
          value={String(value.maxRetries)}
          options={[0, 1, 2, 3].map((n) => ({ value: String(n), label: n ? String(n) : "Off" }))}
          onValueChange={(n) => change({ ...value, maxRetries: Number(n) })}
        />
      </label>
      <label>
        Retry after
        <Dropdown
          aria-label="Retry after"
          disabled={disabled || !value.maxRetries}
          value={String(value.retryMinutes)}
          options={retryIntervals.map((n) => ({ value: String(n), label: `${n} min` }))}
          onValueChange={(n) => change({ ...value, retryMinutes: Number(n) })}
        />
      </label>
      <small>
        {value.maxRetries
          ? `Up to ${value.maxRetries + 1} paid attempts per number. Only busy or unanswered calls are retried during calling hours.`
          : "One attempt per number."}
      </small>
    </div>
  );
}
