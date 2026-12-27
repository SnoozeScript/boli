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

import { Check, Copy } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "./Language";

export function Snippet({ name, value }: { name: string; value: string }) {
  const t = useTranslation();
  const text = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState(false);
  return (
    <div className="setup-snippet">
      <div className="row">
        <strong>{name}</strong>
        <button
          className="plain"
          type="button"
          aria-label={`${t("Copy")} ${name}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(value);
              setError(false);
            } catch {
              setCopied("");
              setError(true);
              text.current?.select();
            }
          }}
        >
          {copied === value ? <Check /> : <Copy />}
          <span aria-live="polite">{copied === value ? t("Copied") : t("Copy")}</span>
        </button>
      </div>
      <textarea
        aria-label={name}
        ref={text}
        readOnly
        dir="auto"
        rows={value.length > 180 ? 4 : value.length > 70 ? 3 : 1}
        value={value}
      />
      {error && <small role="status">{t("Select the text to copy it manually.")}</small>}
    </div>
  );
}
