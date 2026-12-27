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

import { Download, FileSpreadsheet, FileUp, X } from "lucide-react";
import { useRef, useState } from "react";
import { Dropdown } from "../Dropdown";
import { useTranslation } from "../Language";
import template from "./boli-recipients.xlsx?url&inline";
import {
  importRecipients,
  type RecipientSource,
  type recipients,
  selectSheet,
} from "./recipient-import";

export function RecipientList({
  source,
  change,
  list,
  busy,
  setBusy,
}: {
  source: RecipientSource;
  change: (source: RecipientSource) => void;
  list: ReturnType<typeof recipients>;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const t = useTranslation();
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const workbook = "sheets" in source ? source : undefined;
  const invalidRows = list.error.match(/^Check (rows?) ([0-9, …]+)\./);
  const count = list.phones.length;
  const hiddenRows = workbook?.sheets[workbook.sheet]?.hiddenRows;
  const choosingColumn = workbook && workbook.column < 0 && workbook.columns.length > 0;

  async function loadFile(input: File) {
    // Forget the previous destinations before reading a replacement, even if it fails.
    change({ text: "" });
    setBusy(true);
    setError("");
    try {
      change(await importRecipients(input));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Choose an Excel, CSV, TSV or text file.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="recipient-list">
      <div className="row">
        <label htmlFor="campaign-numbers">{t("Phone numbers")}</label>
        <a href={template} download="boli-recipients.xlsx">
          <Download aria-hidden="true" /> {t("Download template")}
        </a>
      </div>
      <input
        hidden
        type="file"
        accept=".xlsx,.csv,.txt,.tsv"
        ref={file}
        disabled={busy}
        onChange={(e) => {
          const input = e.target.files?.[0];
          e.target.value = "";
          if (input) loadFile(input);
        }}
      />
      <div className="recipient-actions">
        <button type="button" disabled={busy} onClick={() => file.current?.click()}>
          <FileUp aria-hidden="true" /> {busy ? t("Loading…") : t("Upload Excel or CSV")}
        </button>
        {source.file && (
          <div className="recipient-file">
            <FileSpreadsheet aria-hidden="true" />
            <bdi title={source.file}>{source.file}</bdi>
            <button
              type="button"
              className="icon"
              aria-label={t("Remove")}
              onClick={() => change({ text: "" })}
            >
              <X />
            </button>
          </div>
        )}
      </div>
      {workbook && (
        <>
          <div className="row recipient-mapping">
            {workbook.sheets.length > 1 && (
              <label>
                {t("Worksheet")}
                <Dropdown
                  aria-label={t("Worksheet")}
                  value={workbook.sheet}
                  options={workbook.sheets.map(({ name }, i) => ({ value: i, label: name }))}
                  onValueChange={(index) =>
                    change(selectSheet(workbook.file, workbook.sheets, Number(index)))
                  }
                />
              </label>
            )}
            {workbook.columns.length > 0 && (
              <label>
                {t("Phone column")}
                <Dropdown
                  aria-label={t("Phone column")}
                  value={workbook.column}
                  options={[
                    { value: -1, label: t("Choose a column"), disabled: true },
                    ...workbook.columns,
                  ]}
                  onValueChange={(column) => change({ ...workbook, column: Number(column) })}
                />
              </label>
            )}
          </div>
          {workbook.columns.length > 0 && (
            <label className="campaign-consent">
              <input
                type="checkbox"
                checked={workbook.header}
                onChange={(e) => change({ ...workbook, header: e.currentTarget.checked })}
              />
              {t("First row is a header")}
            </label>
          )}
        </>
      )}
      {source.file ? (
        <>
          {count > 0 && (
            <textarea
              id="campaign-numbers"
              rows={Math.min(count, 3)}
              dir="ltr"
              readOnly
              value={list.phones.join("\n")}
            />
          )}
          <small>{t("Only phone numbers will be sent.")}</small>
        </>
      ) : (
        <textarea
          id="campaign-numbers"
          rows={3}
          dir="ltr"
          disabled={busy}
          required
          placeholder={t("Paste one number per line")}
          value={"text" in source ? source.text : ""}
          onChange={(e) => {
            setError("");
            change({ text: e.target.value });
          }}
        />
      )}
      <small>{t("Include the country code with +. Ten-digit Indian mobiles get +91.")}</small>
      {hiddenRows && (
        <small>
          {t("Hidden rows skipped")} · {hiddenRows}
        </small>
      )}
      {error && <p role="alert">{t(error)}</p>}
      {list.error ? (
        <p role="alert">
          {invalidRows
            ? `${invalidRows[1] === "row" ? t("Check row") : t("Check rows")} ${invalidRows[2]}. ${workbook ? t("Use one phone number per cell. Paste formulas as values.") : t("Use a phone column for lists with other data.")}`
            : t(list.error)}
        </p>
      ) : source.file && !count && !choosingColumn ? (
        <p role="alert">{t("No phone numbers found.")}</p>
      ) : null}
      <p aria-live="polite">
        {count} {t("/ 1,000 unique")}
        {list.duplicates
          ? ` · ${list.duplicates} ${list.duplicates === 1 ? t("duplicate removed") : t("duplicates removed")}`
          : ""}
        {list.local ? ` · ${list.local} ${t("with +91 added")}` : ""}
      </p>
    </div>
  );
}
