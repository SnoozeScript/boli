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

import { Plus, Upload, X } from "lucide-react";
import { useState } from "react";
import {
  arrayAnswer,
  automatic,
  calculations,
  choices,
  device,
  type Field,
  grid,
  numeric,
  temporal,
  timeInput,
} from "../../builder";
import { ActionButton } from "../ActionTip";
import { Dropdown } from "../Dropdown";
import { useTranslation } from "../Language";
import type { EditorProps } from "./Logic";

export function readList(source: string, xml: boolean) {
  let labels: string[];
  if (xml) {
    if (/<!DOCTYPE/i.test(source)) throw new Error("XML document types are unsupported.");
    const doc = new DOMParser().parseFromString(source, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("Invalid XML.");
    labels = [...doc.querySelectorAll("item,choice")].map(
      (n) => n.querySelector("label")?.textContent?.trim() ?? "",
    );
  } else {
    const records = source
      .trim()
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((line) => {
        const parts: string[] = [];
        let value = "",
          quoted = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (quoted && line[i + 1] === '"') {
              value += '"';
              i++;
            } else quoted = !quoted;
          } else if (!quoted && (ch === "," || ch === "\t")) {
            parts.push(value.trim());
            value = "";
          } else value += ch;
        }
        if (quoted) throw new Error("Check the quotation marks in the list.");
        return [...parts, value.trim()];
      });
    const col = records[0]?.findIndex((v) => v.toLowerCase() === "label") ?? -1;
    if (col !== -1) records.shift();
    labels = records.map((r) => r[Math.max(0, col)] ?? "");
  }
  if (
    labels.length < 2 ||
    labels.length > 10 ||
    labels.some((l) => !l || l.length > 80) ||
    new Set(labels.map((s) => s.toLowerCase())).size !== labels.length
  )
    throw new Error("Use 2–10 distinct labels, up to 80 characters each.");
  return labels;
}
export function ImportList({ set }: { set: EditorProps["set"] }) {
  const t = useTranslation();

  const [error, setError] = useState("");
  return (
    <>
      <label className="import-list">
        <Upload />
        {t("Import CSV or XML")}
        <input
          type="file"
          accept=".csv,.tsv,.xml"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setError("");
            try {
              if (file.size > 65536) throw new Error("Use a list smaller than 64 KB.");
              set({
                options: readList(await file.text(), file.name.toLowerCase().endsWith(".xml")),
              });
            } catch (e) {
              setError(e instanceof Error ? e.message : "Could not read list.");
            }
          }}
        />
      </label>
      {error && <p role="alert">{t(error)}</p>}
    </>
  );
}
export function Details({ field: f, fields, set }: EditorProps) {
  const t = useTranslation();

  const before = fields.slice(
    0,
    fields.findIndex((q) => q.id === f.id),
  );
  const calc = f.calculation ?? { fn: "sum", sources: [] };
  const rows = f.rows ?? [];
  const input = automatic(f.kind) || f.kind === "note";
  return (
    <>
      {device(f.kind) && (
        <small>{t("Choose a replacement type to use this question by phone.")}</small>
      )}
      {f.kind === "hidden" && (
        <label className="limits">
          {t("Fixed value")}
          <input
            value={f.defaultValue ?? ""}
            maxLength={400}
            onChange={(e) => set({ defaultValue: e.target.value })}
          />
        </label>
      )}
      {f.kind === "calculate" && (
        <div className="calc">
          <label>
            {t("Operation")}
            <Dropdown
              value={calc.fn}
              onValueChange={(selectedValue) =>
                set({ calculation: { fn: selectedValue as typeof calc.fn, sources: [] } })
              }
              options={Object.entries(calculations).map(([value, name]) => ({
                value,
                label: t(name),
              }))}
            />
          </label>
          <small>{t("Select earlier inputs in order.")}</small>
          {before
            .filter((q) => numeric(q.kind) || calc.fn === "count")
            .map((q) => {
              const order = calc.sources.indexOf(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  aria-pressed={order !== -1}
                  onClick={() =>
                    set({
                      calculation: {
                        ...calc,
                        sources:
                          order === -1 ? [...calc.sources, q.id] : calc.sources.toSpliced(order, 1),
                      },
                    })
                  }
                >
                  {order === -1 ? "+" : order + 1} · {q.text || t("Untitled")}
                </button>
              );
            })}
        </div>
      )}
      {grid(f.kind) && (
        <div className="options">
          <small>{t("Rows")}</small>
          {rows.map((row, i) => (
            <div key={String(i + 1)} className="row">
              <input
                aria-label={`${t("Row")} ${i + 1}`}
                value={row}
                placeholder={`${t("Row")} ${i + 1}`}
                maxLength={80}
                onChange={(e) => set({ rows: rows.with(i, e.target.value) })}
              />
              <ActionButton
                type="button"
                className="icon"
                aria-label={t("Remove row")}
                disabled={rows.length <= 1}
                onClick={() => set({ rows: rows.toSpliced(i, 1) })}
              >
                <X />
              </ActionButton>
            </div>
          ))}
          <button
            type="button"
            className="plain"
            disabled={rows.length >= 10}
            onClick={() => set({ rows: [...rows, ""] })}
          >
            <Plus />
            {t("Add row")}
          </button>
        </div>
      )}
      {!input && (
        <details className="question-settings">
          <summary>{t("Options")}</summary>
          <div className="setting-grid">
            {(["hint", "guidance", "requiredMessage"] as const).map((key, i) => (
              <label key={key}>
                {[t("Respondent hint"), t("Agent guidance"), t("Required message")][i]}
                <input
                  maxLength={200}
                  value={f[key] ?? ""}
                  onChange={(e) => set({ [key]: e.target.value })}
                />
              </label>
            ))}
            {!arrayAnswer(f.kind) && !device(f.kind) && f.kind !== "acknowledge" && (
              <label htmlFor={`default-${f.id}`}>
                {t("Default answer")}
                {choices(f).length ? (
                  <Dropdown
                    id={`default-${f.id}`}
                    value={f.defaultValue ?? ""}
                    onValueChange={(selectedValue) => set({ defaultValue: selectedValue })}
                    options={[
                      { value: "", label: t("None") },
                      ...choices(f).map((v) => ({
                        value: v,
                        label: f.kind === "yesno" || f.kind === "acknowledge" ? t(v) : v,
                      })),
                    ]}
                  />
                ) : (
                  <input
                    type={temporal(f.kind) ? timeInput(f.kind) : "text"}
                    id={`default-${f.id}`}
                    value={f.defaultValue ?? ""}
                    maxLength={400}
                    onChange={(e) => set({ defaultValue: e.target.value })}
                  />
                )}
              </label>
            )}
            {["single", "multiple", "dropdown"].includes(f.kind) && (
              <label>
                <input
                  type="checkbox"
                  checked={!!f.other}
                  onChange={(e) => set({ other: e.target.checked })}
                />{" "}
                {t("Allow other answers")}
              </label>
            )}
          </div>
        </details>
      )}
    </>
  );
}
export function sectionLabel(fields: Field[], i: number) {
  const f = fields[i];
  return f?.section !== fields[i - 1]?.section ? f?.section : undefined;
}
