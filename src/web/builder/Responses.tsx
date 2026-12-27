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

import { useState } from "react";
import { type Answer, type Field, grid, numeric, temporal, timeInput } from "../../builder";
import { decimalDigits } from "../../language";
import { Dropdown } from "../Dropdown";
import { useTranslation } from "../Language";

type Props = {
  f: Field;
  answer: Answer;
  set: (value: Answer) => void;
  values: string[];
  labels: string[];
};
export function Responses(props: Props) {
  const t = useTranslation();

  const { f, values, labels, answer, set } = props;
  const list = Array.isArray(answer) ? answer : [];
  const [other, setOther] = useState("");
  if (f.kind === "note") return null;

  if (grid(f.kind))
    return (
      <div className="matrix-input">
        {f.rows?.map((row, i) => (
          <label key={row}>
            {row}
            <Dropdown
              aria-label={row}
              value={list[i] ?? ""}
              onValueChange={(selectedValue) =>
                set((f.rows ?? []).map((_, j) => (i === j ? selectedValue : (list[j] ?? ""))))
              }
              options={[
                { value: "", label: t("Select…") },
                ...values.map((v) => ({ value: v, label: v })),
              ]}
            />
          </label>
        ))}
      </div>
    );
  if (values.length) {
    const rank = f.kind === "rank";
    return (
      <>
        {rank && <p>{t("Choose in order of preference. Tap a choice again to remove it.")}</p>}
        <div className="answer-options">
          {values.map((value, i) => {
            const active = Array.isArray(answer) ? list.includes(value) : value === answer;
            return (
              <button
                type="button"
                key={value}
                aria-pressed={active}
                onClick={() =>
                  set(
                    Array.isArray(answer)
                      ? active
                        ? list.filter((v) => v !== value)
                        : [...list, value]
                      : value,
                  )
                }
              >
                {rank && active ? `${list.indexOf(value) + 1}. ` : ""}
                {labels[i]}
              </button>
            );
          })}
        </div>
        {f.other && (
          <label>
            {t("Other")}
            <input
              maxLength={70}
              value={other}
              onChange={(e) => {
                const text = e.target.value;
                setOther(text);
                const v = text.trim() ? `Other: ${text.trim()}` : "";
                set(
                  Array.isArray(answer)
                    ? [...list.filter((s) => !s.startsWith("Other: ")), ...(v ? [v] : [])]
                    : v,
                );
              }}
            />
          </label>
        )}
      </>
    );
  }
  if (f.kind === "long")
    return (
      <label>
        {t("Your answer")}
        <textarea
          rows={4}
          maxLength={2000}
          dir="auto"
          value={answer}
          onChange={(e) => set(e.target.value)}
          placeholder={t("Type a test answer")}
        />
      </label>
    );
  const number = numeric(f.kind);
  return (
    <>
      {f.kind === "range" && (
        <input
          type="range"
          aria-label={t("Range")}
          min={f.min}
          max={f.max}
          step={f.step}
          value={answer || String(f.min)}
          onChange={(e) => set(e.target.value)}
        />
      )}
      <label>
        {t("Your answer")}
        <input
          type={
            temporal(f.kind)
              ? timeInput(f.kind)
              : f.kind === "phone"
                ? "tel"
                : f.kind === "email" || f.kind === "url"
                  ? f.kind
                  : "text"
          }
          dir="auto"
          inputMode={number ? "decimal" : undefined}
          placeholder={t("Type a test answer")}
          autoComplete="off"
          value={answer}
          maxLength={2000}
          onChange={(e) =>
            set(number || f.kind === "phone" ? decimalDigits(e.target.value) : e.target.value)
          }
        />
      </label>
      {f.kind === "counter" && (
        <div className="line">
          <button type="button" onClick={() => set(String(Math.max(0, Number(answer || 0) - 1)))}>
            −1
          </button>
          <button type="button" onClick={() => set(String(Number(answer || 0) + 1))}>
            +1
          </button>
        </div>
      )}
    </>
  );
}
