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
import { type Field, type Group, makeSection } from "../../builder";
import { Dropdown } from "../Dropdown";
import { useTranslation } from "../Language";
import { Dialog } from "./Dialog";
import { Conditions, questionName } from "./Logic";
export function Section({
  fields,
  close,
  apply,
}: {
  fields: Field[];
  close: () => void;
  apply: (fields: Field[]) => void;
}) {
  const t = useTranslation();

  const [start, setStart] = useState(0),
    [end, setEnd] = useState(fields.length - 1),
    [count, setCount] = useState(1);
  const [name, setName] = useState(fields[0]?.section ?? "");
  const [gate, setGate] = useState<Group>();
  const [countId, setCountId] = useState("");
  const earlier = fields.slice(0, start);
  const total = fields.length + (count - 1) * (end - start + 1);
  return (
    <Dialog guide="section" title={t("Group questions")} close={close}>
      <form
        className="section-form"
        onSubmit={(e) => {
          e.preventDefault();
          const rows = fields.slice(start, end + 1);
          apply([
            ...fields.slice(0, start),
            ...makeSection(rows, name.trim(), count, gate, countId),
            ...fields.slice(end + 1),
          ]);
          close();
        }}
      >
        <label>
          {t("Section name")}
          <input
            maxLength={74}
            placeholder={t("Leave blank to ungroup")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          {t("From")}
          <Dropdown
            aria-label={t("From")}
            value={start}
            onValueChange={(selectedValue) => {
              setStart(Number(selectedValue));
              setGate(fields[Number(selectedValue)]?.sectionIf);
              setName(fields[Number(selectedValue)]?.section ?? "");
              setCountId("");
              setEnd(Math.max(end, Number(selectedValue)));
            }}
            options={fields.map((f, value) => ({ value, label: questionName(fields, f.id, t) }))}
          />
        </label>
        <label>
          {t("Through")}
          <Dropdown
            aria-label={t("Through")}
            value={end}
            onValueChange={(selectedValue) => setEnd(Number(selectedValue))}
            options={fields
              .map((f, value) => ({ value, label: questionName(fields, f.id, t) }))
              .slice(start)}
          />
        </label>
        <label>
          {countId ? t("Maximum repetitions") : t("Fixed repetitions")}
          <Dropdown
            value={count}
            onValueChange={(selectedValue) => setCount(Number(selectedValue))}
            options={Array.from({ length: 10 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
          />
        </label>
        {!!earlier.length && (
          <>
            <label>
              {t("Repeat count")}
              <Dropdown
                aria-label={t("Repeat count")}
                value={countId}
                onValueChange={(selectedValue) => setCountId(selectedValue)}
                options={[
                  { value: "", label: t("Fixed") },
                  ...earlier
                    .filter((f) => ["integer", "counter"].includes(f.kind))
                    .map((f) => ({ value: f.id, label: questionName(fields, f.id, t) })),
                ]}
              />
            </label>
            {!countId && (
              <div className="logic-editor">
                <b>{t("Ask this section if")}</b>
                <Conditions
                  value={gate ?? { rules: [], match: "all" }}
                  sources={earlier}
                  fields={fields}
                  previous={earlier}
                  nested
                  set={(g) => setGate(g.rules.length ? g : undefined)}
                />
              </div>
            )}
          </>
        )}
        <small>
          {t("Repeats create editable copies with their own internal links.")} {total}{" "}
          {t("/ 10 fields.")}
        </small>
        <button type="submit" className="cta" disabled={total > 10 || (count > 1 && !name.trim())}>
          {t("Apply section")}
        </button>
      </form>
    </Dialog>
  );
}
